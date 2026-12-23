import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe } from "../libraries/describe.mjs";
import { find, settings } from "../libraries/find.mjs";

const root = fileURLToPath(new URL("../", import.meta.url)), host = join(root, "node_modules/@tsonic/host");
mkdirSync(join(root, ".temp"), { recursive: true });

// A project with packages: { "name": { version, types } }.
function project(context, packages) {
    const folder = mkdtempSync(join(root, ".temp/libraries-"));
    context.after(() => rmSync(folder, { recursive: true }));
    for (const [place, { name, version, types }] of Object.entries(packages)) {
        const at = join(folder, place);
        mkdirSync(at, { recursive: true });
        writeFileSync(join(at, "package.json"), JSON.stringify({ name, version, type: "module", exports: { types: "./index.d.ts", default: "./index.js" } }));
        writeFileSync(join(at, "index.d.ts"), types);
    }
    return folder;
}
const one = (types, version = "1.0.0") => ({ "node_modules/sample": { name: "sample", version, types } });
const texts = answer => answer.declarations.map(row => row.text);
const reasons = answer => answer.omitted.map(row => [row.name, row.inputs, row.reason]);
function sample(context, types, names, members = []) {
    const folder = project(context, one(types));
    return describe(folder, [{ library: find("sample", folder), names }], members)[0];
}

test("a name that is not installed, or has no types, says so", context => {
    const folder = project(context, one("export {};"));
    assert.deepEqual(find("other", folder), { found: false, reason: "There is no package other in node_modules." });
    assert.match(find("node:fs", folder).reason, /@types\/node/);
});

test("two versions of one package are two libraries", context => {
    const folder = project(context, { ...one("export declare function f(x: number): number;"),
        "node_modules/user": { name: "user", version: "1.0.0", types: "export {};" },
        "node_modules/user/node_modules/sample": { name: "sample", version: "2.0.0", types: "export declare function f(x: string): string;" } });
    const first = find("sample", folder), second = find("sample", join(folder, "node_modules/user"));
    assert.deepEqual([first.version, second.version], ["1.0.0", "2.0.0"]);
    const [a] = describe(folder, [{ library: first, names: ["f"] }], []);
    const [b] = describe(join(folder, "node_modules/user"), [{ library: second, names: ["f"] }], []);
    assert.deepEqual([texts(a), texts(b)], [["export declare function f(x: float64): float64;"], ["export declare function f(x: string): string;"]]);
    assert.notEqual(a.declarations[0].id, b.declarations[0].id);
});

test("inputs that can be left out, and any number of inputs", context => {
    const answer = sample(context, "export declare function f(a: string, b?: number): void; export declare function g(...all: string[]): string;", ["f", "g"]);
    assert.deepEqual(texts(answer).slice(0, 5), ["export declare function f(a: string): void;", "export declare function f(a: string, b: float64): void;",
        "export declare function g(): string;", "export declare function g(all0: string): string;", "export declare function g(all0: string, all1: string): string;"]);
    assert.equal(texts(answer).length, 2 + 9);
});

test("an earlier signature takes its calls", context => {
    const answer = sample(context, `
        export declare function f(kind: "a"): number;
        export declare function f(kind: "a" | "b"): string;
        export declare function f(kind: string): boolean;
        export declare function g(x: { deep: { value: string } }): void;
        export declare function g(x: string): string;
        export declare function h(x: any): number;
        export declare function h(x: string): string;`, ["f", "g", "h"]);
    assert.deepEqual(texts(answer), ["export declare function f(kind: string): float64;", "export declare function g(x: string): string;",
        "export declare function h(x: Unknown): float64;"]);
    assert.deepEqual(answer.facts.map(row => row.fact.values), [["a"]]);
});

test("what has no form is left out with its reason", context => {
    const answer = sample(context, `
        export declare function f<T>(x: T): T;
        export declare function g(call: () => void): void;
        export declare function h(): string | number;
        export declare function i(): { a: string };
        export declare const k: string;`, ["f", "g", "h", "i", "k", "none"]);
    assert.deepEqual(texts(answer), []);
    assert.deepEqual(reasons(answer), [["f", 1, "a generic signature"], ["g", 1, "a function"],
        ["h", 0, "the result is a union of several types as the result"], ["i", 0, "the result is an object without a name"],
        ["k", null, "a value that is not a function"], ["none", null, "absent"]]);
});

test("a class is a handle with the members that a program names", context => {
    const types = `export declare class Box { constructor(); private hidden: string; size: number; label: string | undefined; open(): Box; close(force?: boolean): void; other(): string }
        export declare function make(): Box;`;
    const answer = sample(context, types, ["make"], ["size", "label", "open", "close", "hidden"]);
    assert.deepEqual(texts(answer), ["export declare function make(): Box;", `export declare class Box implements ImplicitlyCopyable {
    private constructor();
    size(): float64;
    label(): string | null;
    open(): Box;
    close(): void;
    close(force: boolean): void;
}`]);
    const more = sample(context, types, ["make"], ["size", "label", "open", "close", "hidden", "other"]);
    const ids = answer => answer.declarations.at(-1).members.map(row => row.id);
    assert.deepEqual(ids(more).slice(0, 5), ids(answer));
    assert.equal(ids(more).length, 6);
});

test("options are plain data, and only the fields that are set are passed", context => {
    const answer = sample(context, `
        export interface Options { recursive?: boolean; mode?: "fast" | "slow"; count: number; done?: () => void; name?: string | null }
        export interface Bad { call: { deep: string } }
        export interface Reader { read(): string; size?: number }
        export declare function run(options?: Options): void;
        export declare function bad(x: Bad): void;
        export declare function use(x: Reader): void;`, ["run", "bad", "use"], ["recursive", "mode", "done", "name"]);
    assert.deepEqual(texts(answer), ["export declare function run(): void;", "export declare function run(options: Options): void;",
        "export declare function use(x: Reader): void;", `export declare class Options implements ImplicitlyCopyable {
    recursive: boolean | null;
    mode: string | null;
    count: float64;
    name: string | null;
    constructor(count: float64);
}`, `export declare class Reader implements ImplicitlyCopyable {
    private constructor();
}`]);
    assert.deepEqual(answer.facts.filter(row => row.fact.values).map(row => [row.subject.field, row.fact.values]), [["mode", ["fast", "slow"]]]);
    assert.deepEqual(reasons(answer), [["bad", 1, "an object with a field that has no form"], ["done", 0, "it is a function"]]);
    assert.deepEqual(answer.links.find(row => row.kind === "data").fields.map(row => [row.name, row.optional]),
        [["recursive", true], ["mode", true], ["count", false], ["name", true]]);
});

// Every described call is written in TypeScript, which has to take the signature that the link names.
const modules = {
    "node:fs": ["existsSync", "renameSync", "copyFileSync", "rmSync", "readFileSync", "writeFileSync", "openSync", "closeSync", "statSync", "lstatSync",
        "realpathSync", "mkdtempSync", "mkdirSync", "readdirSync", "appendFileSync", "accessSync", "chmodSync", "readlinkSync", "symlinkSync", "truncateSync"],
    "node:path": ["join", "resolve", "dirname", "basename", "extname", "relative", "normalize", "isAbsolute"],
    "node:os": ["tmpdir", "availableParallelism", "homedir", "platform"],
    "node:crypto": ["hash", "createHash", "randomUUID", "getHashes"],
};
for (const [name, names] of Object.entries(modules)) test(name + ": TypeScript takes the same signatures", () => {
    const folder = host, library = find(name, folder);
    assert.equal(library.found, true, library.reason);
    const [answer] = describe(folder, [{ library, names }], []);
    const values = new Map(answer.facts.filter(row => row.fact.values).map(row => [row.id + row.subject.input, row.fact.values]));
    const own = new Set(answer.declarations.flatMap(row => row.members ? [row.native] : []));
    const links = new Map(answer.links.map(row => [row.id, row])), expected = [];
    let source = `import * as library from ${JSON.stringify(name)};\nimport type * as urls from "node:url";\n`;
    for (const row of answer.declarations.filter(row => row.members === undefined)) {
        const inputs = [...row.text.slice(row.text.indexOf("(") + 1, row.text.lastIndexOf("):")).matchAll(/(\w+): ([^,]+)/g)].map(match => match[2]);
        const types = inputs.map((text, index) => {
            const list = values.get(row.id + index);
            if (list !== undefined) return list.map(item => JSON.stringify(item)).join(" | ");
            return text === "float64" ? "number" : text === "URL" ? "urls.URL" : own.has(text) ? "library." + text : text;
        });
        source += `void library.${row.native}(${types.map((_, index) => `null! as (${types[index]})`).join(", ")});\n`;
        expected.push([row.text, links.get(row.id)]);
    }
    const file = join(folder, "taken.mts"), options = { ...settings, types: [library.types] }, base = ts.createCompilerHost(options);
    const program = ts.createProgram([file], options, { ...base, fileExists: path => path === file || base.fileExists(path),
        getSourceFile: (path, ...rest) => path === file ? ts.createSourceFile(path, source, options.target, true) : base.getSourceFile(path, ...rest) });
    const tree = program.getSourceFile(file), checker = program.getTypeChecker();
    assert.deepEqual(program.getSemanticDiagnostics(tree).map(row => ts.flattenDiagnosticMessageText(row.messageText, "\n")), []);
    const calls = tree.statements.slice(2).map(row => row.expression.expression);
    assert.ok(calls.length >= names.length / 2);
    for (const [index, call] of calls.entries()) {
        const all = checker.getTypeAtLocation(call.expression).getCallSignatures().map(row => row.declaration);
        assert.equal(all.indexOf(checker.getResolvedSignature(call).declaration), expected[index][1].signature, expected[index][0]);
    }
});
