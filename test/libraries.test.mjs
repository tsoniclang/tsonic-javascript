import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { describe, find } from "../libraries/describe.mjs";
import { settings } from "../libraries/find.mjs";
import { startTask } from "../src/runtime/task.mjs";
import { Carrier } from "./libraries/carry.mjs";

const root = fileURLToPath(new URL("../", import.meta.url)), host = join(root, "node_modules/@tsonic/host");
mkdirSync(join(root, ".temp"), { recursive: true });

function folder(context) {
    const made = mkdtempSync(join(root, ".temp/libraries-"));
    context.after(() => rmSync(made, { recursive: true }));
    return made;
}

// A project with packages: { "place": { name, version, types } }.
function project(context, packages) {
    const made = folder(context);
    for (const [place, { name, version, types }] of Object.entries(packages)) {
        const at = join(made, place);
        mkdirSync(at, { recursive: true });
        writeFileSync(join(at, "package.json"), JSON.stringify({ name, version, type: "module", exports: { types: "./index.d.ts", default: "./index.js" } }));
        writeFileSync(join(at, "index.d.ts"), types);
    }
    return made;
}
// A project with the packages of test/libraries/packages.
function installed(context) {
    const made = folder(context);
    cpSync(new URL("libraries/packages/", import.meta.url), join(made, "node_modules"), { recursive: true });
    return made;
}
const one = (types, version = "1.0.0") => ({ "node_modules/sample": { name: "sample", version, types } });
const texts = answer => answer.items.map(row => row.members === undefined ? row.text : row.text + " { " + row.members.map(one => one.text).join(" ") + " }");
const short = answer => texts(answer).map(text => text.replace(/^export declare /, "").replace(" implements ImplicitlyCopyable", ""));
const reasons = answer => answer.omitted.map(row => [row.name, row.inputs?.length ?? null, row.reason]);
const wanted = (from, uses, members = []) => describe(from, uses.map(([name, names]) => ({ library: find(name, from), names })), members);
const sample = (context, types, names, members) => wanted(project(context, one(types)), [["sample", names]], members)[0];

test("a name that is not installed, or has no types, says so", context => {
    const at = project(context, one("export {};"));
    assert.deepEqual(find("other", at), { found: false, reason: "There is no package other in node_modules." });
    assert.match(find("node:fs", at).reason, /@types\/node/);
});

test("two packages with one name are two libraries, also with one version", context => {
    for (const version of ["2.0.0", "1.0.0"]) {
        const at = project(context, { ...one("export interface Box { open(): number } export declare function f(): Box;"),
            "node_modules/user": { name: "user", version: "1.0.0", types: "export {};" },
            "node_modules/user/node_modules/sample": { name: "sample", version, types: "export interface Box { open(): string } export declare function f(): Box;" } });
        const uses = [at, join(at, "node_modules/user")].map(from => ({ library: find("sample", from), names: ["f"] }));
        const answer = describe(at, uses, ["open"]), [a, b] = answer;
        assert.equal(answer.length, 2);
        assert.deepEqual([short(a)[1], short(b)[1]], ["class Box { open(): float64; }", "class Box { open(): string; }"]);
        assert.deepEqual([a.instance, b.instance], ["sample@1.0.0:node_modules/sample", `sample@${version}:node_modules/user/node_modules/sample`]);
        assert.notEqual(a.content, b.content);
        assert.equal(new Set([...a.items, ...b.items].map(row => row.id)).size, 4);
    }
});

test("inputs that can be left out, and any number of inputs", context => {
    const answer = sample(context, "export declare function f(a: string, b?: number): void; export declare function g(...all: string[]): string;", ["f", "g"]);
    assert.deepEqual(short(answer).slice(0, 5), ["function f(a: string): void;", "function f(a: string, b: float64): void;",
        "function g(): string;", "function g(all0: string): string;", "function g(all0: string, all1: string): string;"]);
    assert.equal(answer.items.length, 2 + 9);
});

test("a rest with a tuple has the places of the tuple", context => {
    const answer = sample(context, `
        export declare function join(...parts: [string, string]): string;
        export declare function named(a: number, ...rest: [first: string, second?: boolean]): void;
        export declare function both(...x: [string] | [number, string]): void;
        export declare function tail(...x: [boolean, ...string[]]): void;
        export declare function late(a?: string, ...x: [number]): void;
        export declare function same(a1: string, ...a: string[]): void;
        export declare function any(...x: any): void;`, ["join", "named", "both", "tail", "late", "same", "any"]), all = short(answer);
    const of = name => all.filter(text => text.startsWith("function " + name + "("));
    assert.deepEqual(of("join"), ["function join(parts0: string, parts1: string): string;"]);
    assert.deepEqual(of("named"), ["function named(a: float64, first: string): void;", "function named(a: float64, first: string, second: boolean): void;"]);
    assert.deepEqual(of("both"), ["function both(x0: string): void;", "function both(x0: float64, x1: string): void;"]);
    assert.deepEqual([of("tail").length, ...of("tail").slice(0, 2)], [8, "function tail(x0: boolean): void;", "function tail(x0: boolean, x1: string): void;"]);
    assert.deepEqual(of("late"), ["function late(a: string | null, x0: float64): void;"]);
    assert.equal(of("same")[1], "function same(a1: string, a1_2: string): void;");
    assert.deepEqual([of("any").length, of("any")[1]], [9, "function any(x0: Unknown): void;"]);
    assert.deepEqual(answer.omitted, []);
});

test("a rest whose number of places is not known is left out, and later signatures cannot pass over it", context => {
    const answer = sample(context, `
        export declare function f(...x: [...string[], number]): string;
        export declare function f(x: number): number;
        export declare function g<T extends unknown[]>(name: string, ...x: T): T;
        export declare function g(x: number): number;
        export declare function g(x: string): number;
        export declare function h(...parts: [string, bigint]): void;
        export declare function h(a: string, b: string): void;`, ["f", "g", "h"]);
    assert.deepEqual(short(answer), ["function g(x: float64): float64;", "function h(a: string, b: string): void;"]);
    const number = [{ text: "float64", kind: "number", values: null }], text = [{ text: "string", kind: "text", values: null }];
    assert.deepEqual(answer.omitted.map(row => [row.name, row.inputs, row.reason]), [
        ["f", null, "the number of inputs in x is not known"],
        ["f", [number], "an earlier signature can take the same inputs"],
        ["g", null, "the number of inputs in x is not known"],
        ["g", [text], "an earlier signature can take the same inputs"],
        ["h", [text, [{ kinds: [], native: "bigint" }]], "the input parts1 can be bigint"]]);
});

test("an input named this has to fit the object that the output calls with", context => {
    const answer = sample(context, `
        export declare function prefix(this: { label: string }, x: string): string;
        export declare function prefix(x: string): number;
        export declare function free(this: void, x: string): string;
        export declare function loose(this: unknown): string;
        export declare function value(): (this: { label: string }) => void;
        export declare function open(): (this: void) => void;
        export declare function pair(): (...x: [string, number]) => void;
        export declare function many(): (...x: [...string[], number]) => void;
        export declare function on(call: (this: { label: string }, x: string) => void): void;
        export declare function each(call: (...x: [string, number?]) => void): void;
        export declare class Box { constructor(); own(this: Box): void; self(this: this): void; other(this: { label: string }): void;
            free(this: void): void; maybe?(): void; static make(this: typeof Box): Box; static bad(this: { label: string }): void }`,
    ["prefix", "free", "loose", "value", "open", "pair", "many", "on", "each", "Box"], ["own", "self", "other", "free", "maybe", "make", "bad"]);
    assert.deepEqual(short(answer), ["function free(x: string): string;", "function loose(): string;", "function open(): () => void;",
        "function pair(): (x0: string, x1: float64) => void;", "function on(call: owned<(x: string) => void>): void;",
        "function each(call: owned<(x0: string, x1: float64 | null) => void>): void;",
        "class Box { constructor(); static make(): Box; own(): void; self(): void; free(): void; maybe(value: owned<() => void> | null): void; }"]);
    const receiver = "it needs an object of the type { label: string; }", text = [{ text: "string", kind: "text", values: null }];
    assert.deepEqual(answer.omitted.map(row => [row.name, row.inputs, row.reason]), [
        ["prefix", [text], receiver], ["value", [], "the result is a function that needs an object of the type { label: string; }"],
        ["many", [], "the result is a function whose number of inputs is not known"], ["bad", [], receiver], ["other", [], receiver],
        ["maybe", [], "it is a method that the object can lack"]]);
});

test("an earlier signature takes its calls", context => {
    const answer = sample(context, `
        export declare function f(kind: "a"): number;
        export declare function f(kind: "a" | "b"): string;
        export declare function f(kind: string): boolean;
        export declare function g(x: { deep: { value: [string] } }): void;
        export declare function g(x: string): string;
        export declare function h(x: any): number;
        export declare function h(x: string): string;
        export declare function i<T>(x: T): T;
        export declare function i(x: string): number;`, ["f", "g", "h", "i"]);
    // The second f is left with "b", and has the same inputs as the first one.
    assert.deepEqual(short(answer), ["function f(kind: string): float64;", "function g(x: string): string;", "function h(x: Unknown): float64;", "function i<T>(x: T): T;"]);
    assert.deepEqual(answer.facts.filter(row => row[0] === "stateText").map(row => row.slice(2)), [[0, "a"]]);
    assert.deepEqual(answer.omitted.map(row => [row.name, row.inputs, row.reason]), [
        ["f", [[{ text: "string", kind: "text", values: ["b"] }]], "another signature has the same inputs in Tsonic"],
        ["g", [[{ kinds: ["object"], native: "{ deep: { value: [string]; }; }" }]], "the input x can be { deep: { value: [string]; }; }"],
        ["i", [[{ text: "string", kind: "text", values: null }]], "an earlier signature can take the same inputs"]]);
});

test("null is a value of its own for the first signature that takes it", context => {
    const answer = sample(context, `
        export declare function f(x: null): [number, number];
        export declare function f(x: string | null): string;
        export declare function g(x: null): number;
        export declare function g(x: undefined): string;
        export declare function g(x: void): string;
        export declare function h(x: number | null): number;
        export declare function h(x: string | null): string;
        export declare function i(x: string | null): string;
        export declare function i(x: null, y?: number): [number];
        export declare function j(x: "a" | null, y: null): number;
        export declare function j(x: "a" | "b" | null, y: string | null): string;
        export declare function k(x?: null): number;
        export declare function l(x: null): number;
        export declare function l(x: "a" | null): string;`, ["f", "g", "h", "i", "j", "k", "l"]);
    assert.deepEqual(short(answer), ["function f(x: string): string;", "function h(x: float64 | null): float64;", "function h(x: string): string;",
        "function i(x: string): string;", "function k(): float64;", "function l(x: string): string;"]);
    const none = [{ kinds: ["null"], native: "null" }], can = "the input x can be null";
    assert.deepEqual(answer.omitted.map(row => [row.name, row.inputs, row.reason]), [
        ["f", [none], can], ["g", [none], can], ["i", [none], can], ["i", [none, [{ text: "float64", kind: "number", values: null }]], can],
        ["j", [[{ text: "string | null", kind: "text", values: ["a"] }], none], "the input y can be null"],
        // The first j receives some pairs of these values. That is no part of one input.
        ["j", [[{ text: "string | null", kind: "text", values: ["a", "b"] }], [{ text: "string | null", kind: "text", values: null }]], "an earlier signature can take the same inputs"],
        ["k", [none], can], ["l", [none], can]]);
});

test("a signature with the same inputs in Tsonic is left out with its own values", context => {
    const answer = sample(context, `
        export declare function f(x: "a"): string;
        export declare function f(x: "b"): [number, number];
        export declare function f(x: "c"): number;
        export declare function g(event: "end", call: () => void): string;
        export declare function g(event: "data", call: (text: string) => void): string;
        export declare function g(event: string, call: () => void): number;
        export declare function h(call: (error: Error) => void): string;
        export declare function h(call: (error: TypeError & { code: number }) => void): number;`, ["f", "g", "h"]);
    assert.deepEqual(short(answer), ["function f(x: string): string;", "function g(event: string, call: owned<() => void>): string;",
        "function g(event: string, call: owned<(text: string) => void>): string;", "function h(call: owned<(error: Error) => void>): string;"]);
    const text = value => [[{ text: "string", kind: "text", values: [value] }]];
    // A call of g with another text is refused, because the texts of the first signature are known. The second h would refuse the calls of the first.
    assert.deepEqual(answer.omitted.map(row => [row.name, row.inputs, row.reason]), [
        ["f", text("b"), "the result is a tuple"], ["f", text("c"), "another signature has the same inputs in Tsonic"]]);
});

test("signatures are tried in the order of TypeScript", context => {
    const answer = sample(context, `
        export declare function f(x: string): string;
        export declare function f(x: "end"): [number];
        export declare function g(x: string): string;
        export declare function g(x: "end"): number;
        export declare function h(x: "end" | null): number;
        export declare function h(x: string): string;
        export declare function i(x: "end", call: () => void): number;
        export declare function i(x: string, call: (part: string) => void): number;
        export declare function j(x: \`on\${string}\`): number;
        export declare function j(x: string): string;
        export declare function k(x: { name: string; size?: number }): number;
        export declare function k(x: { name: string }): string;`, ["f", "g", "h", "i", "j", "k"]);
    assert.deepEqual(short(answer).filter(text => text.startsWith("function")), ["function f(x: string): string;", "function g(x: string): float64;", "function h(x: string | null): float64;", "function h(x: string): string;",
        "function i(x: string, call: owned<() => void>): float64;", "function i(x: string, call: owned<(part: string) => void>): float64;", "function k(x: k_x): float64;"]);
    const text = values => [[{ text: "string", kind: "text", values }]];
    assert.deepEqual(answer.omitted.filter(row => row.name !== "k").map(row => [row.name, row.inputs, row.reason]), [["f", text(["end"]), "the result is a tuple"],
        ["h", text(["end"]), "an earlier signature takes these values"], ["j", [[{ kinds: ["text"], native: "`on${string}`" }]], "the input x can be `on${string}`"],
        ["j", text(null), "an earlier signature can take the same inputs"]]);
    assert.deepEqual(answer.omitted.filter(row => row.name === "k").map(row => row.reason), ["an earlier signature can take the same inputs"]);
    assert.deepEqual(answer.links.filter(row => ["f", "g"].includes(row.name)).map(row => row.signature), [0, 1]);
});

test("a function that never returns stays one", context => {
    const answer = sample(context, `
        export declare function f(run: () => never): never;
        export declare function f(run: () => void): void;
        export declare function g(run: () => never): string;
        export declare function h(run: () => string | never): void;`, ["f", "g", "h"]);
    assert.deepEqual(short(answer), ["function f(run: owned<() => never>): never;", "function f(run: owned<() => void>): void;", "function g(run: owned<() => never>): string;",
        "function h(run: owned<() => string>): void;"]);
    const [never, normal] = answer.items, ends = answer.facts.filter(row => row[4] === "ends");
    assert.deepEqual([ends.map(row => row[1]), ends.some(row => row[1] === normal.id)], [[never.id], false]);
});

test("what has no form is left out with its reason and its inputs", context => {
    const answer = sample(context, `
        export declare function f(a: string, call: { (x: string): void; (x: number): void }): void;
        export declare function g(): string | "a" | [number];
        export declare function h(): { [key: string]: number };
        export declare function i(x: bigint | string, y: number): void;
        export declare function j(): { a: string } | { b: string };
        export declare function k<T>(x: T): T | null;
        export declare enum E { A }
        export declare namespace N { const x: number }`, ["f", "g", "h", "i", "j", "k", "E", "N", "none"]);
    assert.deepEqual(short(answer), ["function i(x: string, y: float64): void;", "function k<T>(x: T): T | null;"]);
    assert.deepEqual(answer.omitted.map(({ id, ...row }) => row), [
        { owner: null, name: "f", reason: "the input call can be { (x: string): void; (x: number): void; }",
            inputs: [[{ text: "string", kind: "text", values: null }], [{ kinds: ["function"], native: "{ (x: string): void; (x: number): void; }" }]] },
        { owner: null, name: "g", reason: "the result is a tuple", inputs: [] },
        { owner: null, name: "h", reason: "the result is an object with any keys", inputs: [] },
        { owner: null, name: "i", reason: "the input x can be bigint", inputs: [[{ kinds: [], native: "bigint" }], [{ text: "float64", kind: "number", values: null }]] },
        { owner: null, name: "j", reason: "the result is a union of types that cannot be told apart", inputs: [] },
        { owner: null, name: "E", reason: "an enumeration", inputs: null }, { owner: null, name: "N", reason: "a namespace", inputs: null }]);
    assert.deepEqual(answer.absent, ["none"]);
});

test("a class is a handle with the members that a program names", context => {
    const types = `export declare class Base { id(): number }
        export declare class Box extends Base { private constructor(x: number); private hidden: string; protected own: string; size: number;
            readonly label: string | undefined; get far(): number; open(): Box; close(force?: boolean): void; other(): string; maybe?(): void }
        export declare function make(): Box; export declare function use(x: Box, y: Base): void;`;
    const members = ["size", "label", "open", "close", "hidden", "own", "far", "maybe", "asBase", "id"], answer = sample(context, types, ["make", "use", "Box"], members);
    assert.deepEqual(short(answer), ["function make(): Box;", "function use(x: Box, y: Base): void;", "class Box { size(): float64; size(value: float64): void; "
        + "label(): string | null; far(): float64; open(): Box; close(): void; close(force: boolean): void; "
        + "maybe(value: owned<() => void> | null): void; id(): float64; asBase(): Base; }", "class Base { id(): float64; }"]);
    assert.deepEqual(reasons(answer), [["constructor", null, "no constructor that a program can call"], ["maybe", 0, "it is a method that the object can lack"]]);
    const more = sample(context, types, ["make", "use", "Box"], [...members, "other"]), ids = answer => answer.items[2].members.map(row => row.id);
    assert.ok(ids(answer).every(id => ids(more).includes(id)));
    assert.equal(ids(more).length, ids(answer).length + 1);
});

test("a type parameter with a bound stands for the bound", context => {
    const answer = sample(context, `
        export declare function f<T extends string | number>(x: T): T;
        export declare function g<T extends { size: number }>(x: T): T;
        export declare class Store<K extends string, V extends {}> { constructor(); set(key: K, value: V): this; keys(): K[]; get(key: string): V | undefined }`,
    ["f", "g", "Store"], ["set", "keys", "get"]);
    assert.deepEqual(short(answer), ["function f(x: string): string | float64;", "function f(x: float64): string | float64;", "function g(x: g_x): g_result;",
        "class g_x { size: float64; constructor(size: float64); }", "class g_result {  }", "class Store<V> { constructor(); keys(): string[]; get(key: string): V | null; }"]);
    assert.deepEqual(reasons(answer), [["set", 2, "the input key can be K"]]);
});

test("options are plain data, and only the fields that are set are passed", context => {
    const answer = sample(context, `
        export interface Options { recursive?: boolean; mode?: "fast" | "slow"; count: number; kind: "fixed"; done?: () => void; name?: string | null; big?: bigint; nothing?: undefined }
        export interface Bad { call: { deep: bigint } }
        export interface Reader { read(): string; size?: number }
        export declare function run(options?: Options): void;
        export declare function bad(x: Bad): void;
        export declare function use(x: Reader): void;`, ["run", "bad", "use"], ["recursive", "mode", "done", "name", "big", "nothing"]);
    assert.deepEqual(short(answer), ["function run(): void;", "function run(options: owned<Options>): void;",
        "class Options { recursive: boolean | null; mode: string | null; count: float64; done: (() => void) | null; name: string | null; constructor(count: float64); }"]);
    const field = answer.items.at(-1).members.find(row => row.name === "mode");
    assert.deepEqual(answer.facts.filter(row => row[0] === "stateText"), [["stateText", field.id, 0, "fast"], ["stateText", field.id, 0, "slow"]]);
    assert.deepEqual(reasons(answer), [["bad", 1, "the input x can be Bad"], ["use", 1, "the input x can be Reader"], ["big", null, "bigint"], ["nothing", null, "a field that is always empty"]]);
    assert.deepEqual(answer.links.find(row => row.kind === "data").fields.map(row => [row.name, row.optional, row.fixed]), [["recursive", true, undefined],
        ["mode", true, undefined], ["count", false, undefined], ["kind", false, "fixed"], ["done", true, undefined], ["name", true, undefined]]);
});

// The functions of node-js, with the calls that its programs make. Node's own modules have to offer all of them.
const text = "string", bytes = "Slice<uint8>", needed = {
    "node:path": { basename: ["path: string", "path: string, suffix: string"], dirname: ["path: string"], extname: ["path: string"], isAbsolute: ["path: string"],
        join: ["paths0: string, paths1: string"], normalize: ["path: string"], relative: ["from: string, to: string"], resolve: ["paths0: string, paths1: string"], sep: [""] },
    "node:os": { EOL: [""], arch: [""], availableParallelism: [""], homedir: [""], hostname: [""], platform: [""], tmpdir: [""] },
    "node:process": { argv: [""], cwd: [""], exit: ["code: float64"], pid: [""], platform: [""], stderr: [""], stdout: [""] },
    "node:fs": { appendFileSync: ["path: string, data: string"], copyFileSync: ["src: string, dest: string"], existsSync: ["path: string"], lstatSync: ["path: string"],
        mkdirSync: ["path: string", "path: string, options: mkdirSync_options"], mkdtempSync: ["prefix: string"], readFileSync: ["path: string", "path: string, options: string"],
        readdirSync: ["path: string"], realpathSync: ["path: string"], renameSync: ["oldPath: string, newPath: string"], rmSync: ["path: string", "path: string, options: RmOptions"],
        statSync: ["path: string"], symlinkSync: ["target: string, path: string"], unlinkSync: ["path: string"], writeFileSync: [`file: string, data: ${text}`, `file: string, data: ${bytes}`] },
    "node:crypto": { hash: [`algorithm: string, data: ${text}`, `algorithm: string, data: ${bytes}`], randomBytes: ["size: float64"], randomUUID: [""], createHash: ["algorithm: string"] },
    "node:child_process": { spawnSync: ["command: string, args: Slice<string>", "command: string, args: Slice<string>, options: SpawnSyncOptionsWithStringEncoding"] },
    "node:fs/promises": { copyFile: ["src: string, dest: string"], mkdir: ["path: string"], mkdtemp: ["prefix: string"], readFile: ["path: string", "path: string, options: string"],
        readdir: ["path: string"], rename: ["oldPath: string, newPath: string"], rm: ["path: string"], stat: ["path: string"], writeFile: [`file: string, data: ${text}`, `file: string, data: ${bytes}`],
        unlink: ["path: string"] },
    "node:timers/promises": { setTimeout: ["delay: float64"] },
};
const members = ["recursive", "force", "encoding", "size", "mtimeMs", "isFile", "isDirectory", "isSymbolicLink", "write", "status", "stdout", "stderr", "error", "update", "digest"];

test("Node's modules offer every function of node-js", () => {
    const answer = wanted(host, Object.entries(needed).map(([name, calls]) => [name, Object.keys(calls)]), members);
    for (const [name, calls] of Object.entries(needed)) {
        const row = answer.find(row => row.module === name);
        for (const [called, all] of Object.entries(calls)) for (const inputs of all) {
            assert.ok(row.items.some(item => item.text.startsWith("export declare function " + called + "(" + inputs + ")")), name + " " + called + "(" + inputs + ")");
        }
    }
    const all = answer.flatMap(row => row.items), named = (module, name) => short(answer.find(row => row.module === module)).find(text => text.startsWith("class " + name + " "));
    assert.equal(all.length < 300, true, "the number of declarations: " + all.length);
    for (const part of ["size(): float64;", "mtimeMs(): float64;", "isFile(): boolean;", "isDirectory(): boolean;", "isSymbolicLink(): boolean;"]) assert.ok(named("node:fs", "Stats").includes(part), part);
    assert.ok(named("node:fs", "RmOptions").includes("force: boolean | null; ") && named("node:fs", "RmOptions").includes("recursive: boolean | null; "));
    assert.ok(named("node:child_process", "SpawnSyncReturns_Object<T>").includes("stdout(): T;"));
    assert.ok(answer.find(row => row.module === "node:fs/promises").refers.some(row => row.name === "Stats"));
    const { facts, items } = answer.find(row => row.module === "node:process"), exit = items.find(row => row.name === "exit");
    assert.ok(facts.some(row => row[1] === exit.id && row[4] === "ends" && row[5] === "no"));
});

// Every described call is written in TypeScript with the types of its link, which has to take the signature that the link names.
function taken(at, uses, members) {
    const libraries = uses.map(([name, names]) => ({ library: find(name, at), names })), answer = describe(at, libraries, members), links = new Map(answer.flatMap(row => row.links).map(row => [row.id, row]));
    const lines = [], expected = [];
    for (const row of answer) for (const item of row.items.filter(item => item.members === undefined)) {
        const link = links.get(item.id), { access } = link;
        if (link.kind !== "function") continue;
        const target = access.how === "named" ? `(await import(${JSON.stringify(access.module)}))[${JSON.stringify(access.name)}]`
            : `(await import(${JSON.stringify(access.module)})).default${access.how === "member" ? `[${JSON.stringify(access.name)}]` : ""}`;
        // One call with everything that each input can be, one for each part of it, and one with a written text.
        const types = link.types.map(list => list.map(type => type.replace(/import\("(\/[^"]+)"/g, 'import("$1.js"'))), whole = types.map(list => `null! as (${list.join(" | ")})`);
        const single = type => type === "null" || type === "undefined" ? type : `null! as (${type})`;
        const written = types.map((list, index) => list.includes("string") ? '"some text"' : whole[index]);
        for (const values of new Set([whole, written, ...types.flatMap((list, index) => list.map(type => whole.with(index, single(type))))].map(row => row.join(", ")))) {
            lines.push(`void ${target}(${values});`);
            expected.push([item.text + " with " + values, link.signature]);
        }
    }
    const file = join(at, "taken.mts"), node = libraries.find(row => row.library.native.startsWith("node:")), options = { ...settings, types: node === undefined ? [] : [node.library.types] };
    const base = ts.createCompilerHost(options), source = `type T = string;\n` + lines.join("\n") + "\nexport {};\n";
    const program = ts.createProgram([file], options, { ...base, fileExists: path => path === file || base.fileExists(path),
        getSourceFile: (path, ...rest) => path === file ? ts.createSourceFile(path, source, options.target, true) : base.getSourceFile(path, ...rest) });
    const tree = program.getSourceFile(file), checker = program.getTypeChecker();
    assert.deepEqual(program.getSemanticDiagnostics(tree).map(row => source.slice(row.start, row.start + 150) + ": " + ts.flattenDiagnosticMessageText(row.messageText, "\n")), []);
    const calls = tree.statements.slice(1, -1).map(row => row.expression.expression);
    for (const [index, call] of calls.entries()) {
        const all = checker.getTypeAtLocation(call.expression).getCallSignatures().map(row => row.declaration);
        assert.equal(all.indexOf(checker.getResolvedSignature(call).declaration), expected[index][1], expected[index][0]);
    }
    return calls.length;
}

test("TypeScript takes the same signatures of Node's modules", () => {
    const more = { "node:fs": ["openSync", "closeSync", "accessSync", "chmodSync", "readlinkSync", "truncateSync", "watch", "readFile", "stat"], "node:crypto": ["getHashes", "createHmac", "scryptSync"],
        "node:child_process": ["execFileSync", "spawn"] };
    const uses = Object.entries(needed).filter(([name]) => name !== "node:process").map(([name, calls]) => [name, [...Object.keys(calls), ...more[name] ?? []]]);
    assert.ok(taken(host, uses, members) > 150);
});

test("TypeScript takes the same signatures of packages", context => {
    const uses = [["texts", ["increase", "split", "show", "read", "sum", "waiting", "failing", "compile", "rule", "check", "longest"]], ["tree", ["grow", "walk", "same"]]];
    assert.equal(taken(installed(context), uses, ["enter", "upper", "as", "limit"]), 29);
});

const packages = [["texts", ["Store", "Token", "Settings", "Token_Object", "count", "version", "increase", "map", "longest", "later", "failing", "split", "show", "read", "sum", "waiting", "compile", "rule", "check", "none"]],
    ["page", ["Page"]], ["tree", ["grow", "walk", "same", "Node", "Walker"]]];
const fields = ["most", "named", "size", "label", "values", "set", "get", "each", "kind", "text", "at", "accept", "name", "upper", "limit", "as", "rules", "names", "render", "parse",
    "use", "html", "highlight", "value", "children", "parent", "enter", "order"];

test("a type is described in its module, and every name of a text is known there", context => {
    const answer = wanted(installed(context), packages, fields), known = new Set(["string", "float64", "boolean", "void", "never", "Unknown", "Slice", "uint8", "owned", "Task", "Error", "ImplicitlyCopyable"]);
    assert.deepEqual(answer.map(row => [row.native, row.refers.map(item => item.name), row.passes.map(item => item.name)]), [["texts/index.d.ts", [], []],
        ["page/lib/index.d.ts", ["Token_Object"], []], ["tree/dist/index.d.ts", ["Node_Object", "Walk"], ["Node", "Walker"]], ["tree/dist/types.d.ts", [], []]]);
    const ids = new Set(answer.flatMap(row => row.items).flatMap(row => [row, ...row.members ?? []]).map(row => row.id));
    assert.equal(ids.size, answer.flatMap(row => row.items).flatMap(row => [row, ...row.members ?? []]).length);
    const left = answer.flatMap(row => row.omitted.map(item => item.id));
    assert.equal(new Set([...ids, ...left]).size, ids.size + left.length);
    for (const row of answer) {
        for (const other of [...row.refers, ...row.passes]) assert.ok(ids.has(other.id), other.name);
        for (const fact of row.facts) assert.ok(ids.has(fact[1]), fact.join(" "));
        const source = row.items.map(item => item.members === undefined ? item.text : item.text + " {\n" + item.members.map(one => one.text).join("\n") + "\n}").join("\n");
        const tree = ts.createSourceFile("module.d.ts", source, ts.ScriptTarget.ESNext, true);
        assert.deepEqual(tree.parseDiagnostics.map(row => row.messageText), []);
        const names = new Set([...row.items.map(item => item.name), ...row.refers.map(item => item.name)]);
        (function visit(node, open) {
            const inner = node.typeParameters === undefined ? open : [...open, ...node.typeParameters.map(item => item.name.text)];
            if (ts.isTypeReferenceNode(node)) assert.ok(known.has(node.typeName.text) || names.has(node.typeName.text) || inner.includes(node.typeName.text), node.typeName.text);
            node.forEachChild(child => visit(child, inner));
        })(tree, []);
    }
    assert.deepEqual(answer[0].absent, ["none"]);
});

const task = frame => startTask(frame, null), settle = task => new Promise(resolve => task.take(resolve));

test("the links of packages do on Node what a direct call does", async context => {
    const at = installed(context), answer = wanted(at, packages, fields);
    const load = name => import(pathToFileURL(createRequire(join(at, "main.js")).resolve(name)).href), carrier = new Carrier(answer, load);
    const texts = (text, ...inputs) => carrier.call("index.d.ts", text, inputs), page = (text, ...inputs) => carrier.call("lib/index.d.ts", text, inputs);
    const tree = (text, ...inputs) => carrier.call("dist/index.d.ts", text, inputs), node = (text, ...inputs) => carrier.call("dist/types.d.ts", text, inputs);
    const make = "export declare function ";
    // A live export is read each time.
    assert.equal(await texts(make + "count(): float64;"), 0);
    await texts(make + "increase(by: float64): void;", 3);
    assert.equal(await texts(make + "count(): float64;"), 3);
    assert.equal(await texts(make + "version(): string;"), "2.1.0");
    // Generic functions, functions as inputs and results, absence.
    assert.deepEqual(await texts(make + "map<T, U>(list: Slice<T>, call: owned<(item: T, index: float64) => U>): U[];", ["a", "b"], (item, index) => item + index), ["a0", "b1"]);
    assert.equal(await texts(make + "longest(list: Slice<string>): string | null;", ["a", "bcd", "ef"]), "bcd");
    assert.equal(await texts(make + "longest(list: Slice<string>): string | null;", []), null);
    assert.equal((await texts(make + "compile(pattern: string): (text: string) => boolean;", "b"))("abc"), true);
    // Tasks in both directions, and an error that is no error.
    const own = {};
    assert.deepEqual(await settle(await texts(make + "later<T>(milliseconds: float64, value: T): Task<T>;", 1, own)), { ok: true, value: own });
    assert.deepEqual(await settle(await texts(make + "waiting(work: owned<() => Task<float64>>): Task<float64>;", () => task((function* () { return 4; })()))), { ok: true, value: 5 });
    const failed = await settle(await texts(make + "failing(value: Unknown): Task<string>;", "bad"));
    assert.deepEqual([failed.ok, failed.value instanceof Error, failed.value.message], [false, true, "bad"]);
    // Bytes, and results that a field of the options decides.
    assert.deepEqual(await settle(await texts(make + "sum(bytes: Slice<uint8>): Task<float64>;", { data: new Uint8Array([1, 2, 3, 9]), count: 3 })), { ok: true, value: 6 });
    const buffer = await texts(make + "read(text: string, options: read_options): uint8[];", "hé", {});
    assert.deepEqual([buffer.data.constructor, buffer.count, [...buffer.data]], [Uint8Array, 3, [104, 195, 169]]);
    assert.equal(await texts(make + "read(text: string, options: read_options_2): string;", "a", { upper: true }), "A");
    assert.equal((await texts(make + "read(text: string, options: read_options_3): string | uint8[];", "ab", { as: "bytes", upper: null })).count, 2);
    // An object that the program makes, without the fields that are empty, and one of the library.
    const show = kind => make + `show(token: ${kind}, settings: Settings): string;`, set = { upper: true, limit: null };
    assert.equal(await texts(show("Token"), { kind: "word", text: "ab", at: null }, set), "AB");
    const [, , second] = await texts(make + "split(text: string): Token_Object[];", "ab cd");
    assert.equal(await texts(show("Token_Object"), second, { upper: true, limit: 3 }), "CD@");
    assert.deepEqual([await texts("Token_Object.at(): float64 | null;", second), await texts("Token_Object.kind(): string;", second)], [3, "word"]);
    // A generic class, whose member gives the object itself.
    const store = await texts("Store.constructor(first: V);", 1), seen = [];
    assert.equal(await texts("Store.set(key: K, value: V): Store<K, V>;", store, "b", 2), store);
    await texts("Store.each(call: owned<(value: V, key: K) => void>): void;", store, (value, key) => { seen.push([key, value]); });
    assert.deepEqual([await texts("Store.get(key: K): V | null;", store, "b"), await texts("Store.get(key: K): V | null;", store, "c")], [2, null]);
    assert.deepEqual([seen, await texts("Store.size(): float64;", store), await texts("Store.label(): string | null;", store)], [[["first", 1], ["b", 2]], 2, null]);
    await texts("Store.label(value: string | null): void;", store, "x");
    assert.equal(await texts("Store.label(): string | null;", store), "x");
    assert.equal((await texts("Store.static named(name: string): Store<string, string>;", "n")).get("first"), "n");
    // CommonJS: the module is the class.
    const options = { html: true, highlight: (text, language) => language + ":" + text }, made = await page("Page.constructor(options: owned<Options>);", options);
    assert.equal(await page("Page.render(source: string): string;", made, "<a>"), "<p>text:<a></p>");
    const plain = await page("Page.constructor(mode: string, options: owned<Options>);", "plain", { html: null, highlight: null });
    let used = null;
    assert.equal(await page("Page.use(plugin: owned<(page: Page) => void>): Page;", plain, page => { used = page; }), plain);
    assert.deepEqual([used, await page("Page.render(source: string): string;", plain, "<a>")], [plain, "&lt;a>"]);
    assert.deepEqual(await page("Rules_Object.names(): string[];", await page("Page.rules(): Rules_Object;", plain)), ["code"]);
    // A default export, data that contains itself, and a function in a field.
    const top = await tree(make + "grow(depth: float64): Node_Object;", 2), [left, right] = await node("Node_Object.children(): Node_Object[];", top);
    assert.deepEqual([await node("Node_Object.parent(): Node_Object | null;", left), await node("Node_Object.parent(): Node_Object | null;", top)], [top, null]);
    assert.equal(await tree(make + "same(a: Node_Object, b: Node_Object): boolean;", left, right), false);
    assert.equal(await tree(make + "walk(node: Node_Object, walk: owned<Walk>): float64;", top, { order: "before", enter: node => node !== left && null }), 1 + 3);
});

test("the links of Node's modules work on Node", async context => {
    const at = folder(context), answer = wanted(host, Object.entries(needed).map(([name, calls]) => [name, Object.keys(calls)]), members), carrier = new Carrier(answer, name => import(name));
    const call = (module, text, ...inputs) => carrier.call("node:" + module, "export declare function " + text, inputs), file = join(at, "a.txt"), data = { data: new Uint8Array([104, 105, 0]), count: 2 };
    await call("fs", "writeFileSync(file: string, data: Slice<uint8>): void;", file, data);
    assert.equal(await call("fs", "readFileSync(path: string, options: string): string;", file, "utf8"), "hi");
    const read = await call("fs", "readFileSync(path: string): uint8[];", file);
    assert.deepEqual([read.data.constructor, [...read.data]], [Uint8Array, [104, 105]]);
    const { ok, value: stats } = await settle(await call("fs/promises", "stat(path: string): Task<Stats>;", file));
    assert.deepEqual([ok, await carrier.call("node:fs", "Stats.size(): float64;", [stats]), await carrier.call("node:fs", "Stats.isDirectory(): boolean;", [stats])], [true, 2, false]);
    const missing = await settle(await call("fs/promises", "readFile(path: string): Task<uint8[]>;", join(at, "none")));
    assert.deepEqual([missing.ok, missing.value.code], [false, "ENOENT"]);
    await call("fs", "mkdirSync(path: string, options: mkdirSync_options): string | null;", join(at, "x/y"), {});
    await call("fs", "rmSync(path: string, options: RmOptions): void;", join(at, "x"), { recursive: true, force: null });
    assert.deepEqual(await call("fs", "readdirSync(path: string): string[];", at), ["a.txt"]);
    assert.equal(await call("path", "join(paths0: string, paths1: string): string;", "a", "../b"), "b");
    assert.equal(await call("process", "cwd(): string;"), process.cwd());
    assert.equal((await call("process", "argv(): string[];")).length, process.argv.length);
    assert.equal(await call("crypto", "hash(algorithm: string, data: Slice<uint8>): string;", "md5", data), "49f68a5c8493ec2c0bf489821c21fc3b");
    assert.equal((await call("crypto", "randomBytes(size: float64): uint8[];", 5)).count, 5);
    assert.deepEqual(await settle(await call("timers/promises", "setTimeout(delay: float64): Task<void>;", 1)), { ok: true, value: undefined });
    const run = await call("child_process", "spawnSync(command: string, args: Slice<string>, options: SpawnSyncOptionsWithStringEncoding): SpawnSyncReturns_Object<string>;",
        process.execPath, ["-p", "1 + 1"], { encoding: "utf8" });
    assert.deepEqual([await carrier.call("node:child_process", "SpawnSyncReturns_Object.stdout(): T;", [run]), await carrier.call("node:child_process", "SpawnSyncReturns_Object.status(): float64 | null;", [run])], ["2\n", 0]);
});
