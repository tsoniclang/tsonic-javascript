import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { compile, exercise, execute, run, sandbox, text } from "./support/project.mjs";

// Programs that call functions of Node and of packages. The real compiler checks and writes them, and Node runs them.

// A project with the types of Node and with packages: { name: { types, code } }.
function project(packages = {}) {
    const cwd = sandbox();
    mkdirSync(join(cwd, "node_modules"));
    symlinkSync(resolve("node_modules/@tsonic/host/node_modules/@types"), join(cwd, "node_modules/@types"));
    for (const [name, { types, code }] of Object.entries(packages)) {
        const at = join(cwd, "node_modules", name);
        mkdirSync(at, { recursive: true });
        writeFileSync(join(at, "package.json"), JSON.stringify({ name, version: "1.0.0", type: "module", exports: { types: "./index.d.ts", default: "./index.js" } }));
        writeFileSync(join(at, "index.d.ts"), types);
        writeFileSync(join(at, "index.js"), code);
    }
    return cwd;
}
function built(packages, source, names, options) {
    const cwd = project(packages);
    writeFileSync(join(cwd, "main.ts"), source);
    return compile({}, { cwd, names, ...options });
}

test("a program uses functions of Node", () => {
    const output = built({}, `
        import { existsSync, readFileSync, writeFileSync } from "node:fs";
        import * as paths from "node:path";
        export function copy(folder: string, from: string, to: string): string {
            const path = paths.join(folder, from);
            const target = paths.join(folder, to);
            if (!existsSync(path)) return paths.basename(path);
            writeFileSync(target, readFileSync(path, "utf8"));
            return readFileSync(target, "utf8");
        }
        export function read(path: string): string { return readFileSync(path, "utf8"); }
        export function readable(path: string): boolean { try { readFileSync(path, "utf8"); return true; } catch { return false; } }
    `, ["copy", "read", "readable"]);
    writeFileSync(join(output.cwd, "a.txt"), "text");
    exercise(output, `
        assert.equal(api.copy(process.cwd(), "a.txt", "b.txt"), "text");
        assert.equal(api.copy(process.cwd(), "c.txt", "b.txt"), "c.txt");
        assert.throws(() => api.read("none"), error => error instanceof Error && error.message.startsWith("ENOENT: no such file"));
        assert.deepEqual([api.readable("a.txt"), api.readable("none")], [true, false]);
    `);
    assert.deepEqual([...new Set(output.manifest.bindings.map(row => row.specifier))].sort(), ["node:fs", "node:path"]);
});

const words = {
    types: `export declare function pick(list: string, at?: number): string | undefined;
        export declare function show(value: string | null): string | null;
        export declare function kind(value: string | number | boolean): string;
        export declare function either(yes: boolean): string | number;
        export declare function run(call: (text: string | undefined, count: number) => string | number): string;
        export declare function next(): () => string;
        export declare function broken(kind: "error" | "text" | "nothing"): void;
        export declare const version: string; export declare function half(): string;
        declare const all: { limit: number; name?: string; size(text: string): number };
        export default all;`,
    code: `export const seen = [];
        export const pick = (...inputs) => { seen.push(["pick", ...inputs]); return inputs[0][inputs[1] ?? 0]; };
        export const show = value => { seen.push(["show", value]); return value; };
        export const kind = value => typeof value;
        export const either = yes => yes ? "word" : 4;
        export const run = call => { const made = call("a", 1), other = call(undefined, 2); return typeof made + made + typeof other + other; };
        export const next = () => { let count = 0; return () => { count += 1; if (count === 2) throw "again"; return "!"; }; };
        export const broken = kind => { throw kind === "error" ? new TypeError("an error") : kind === "text" ? "a text" : undefined; };
        export const version = "1.2", half = () => "\\ud800";
        const all = { limit: 1, size(text) { return text.length * this.limit; } };
        export default all;`,
};

test("values are converted on their way into a library and back", () => {
    const output = built({ words }, `
        import { either, kind, next, pick, show, version } from "words";
        export function first(list: string): string { return pick(list) ?? "none"; }
        export function at(list: string, position: float64): string { return pick(list, position) ?? "none"; }
        export function shown(value: string | null): string | null { return show(value); }
        export function kinds(which: int32): string { return which === 0 ? kind("a") : which === 1 ? kind(1) : kind(true); }
        export function made(yes: boolean): string { const value = either(yes); return is<string>(value) ? value : "number"; }
        export function called(): string { let call = next(); return call(); }
        export function known(): string { return version(); }
    `, ["first", "at", "shown", "kinds", "made", "called", "known"]);
    exercise(output, `
        import { seen } from "words";
        assert.equal(api.first("xyz"), "x"); assert.equal(api.first(""), "none");
        assert.equal(api.at("xyz", 2), "z"); assert.equal(api.at("xyz", 9), "none");
        assert.deepEqual(seen.splice(0), [["pick", "xyz"], ["pick", ""], ["pick", "xyz", 2], ["pick", "xyz", 9]]);
        assert.equal(api.shown("a"), "a"); assert.equal(api.shown(null), null);
        assert.deepEqual([0, 1, 2].map(api.kinds), ["string", "number", "boolean"]);
        assert.equal(api.made(true), "word"); assert.equal(api.made(false), "number");
        assert.equal(api.called(), "!");
        assert.equal(api.known(), "1.2");
    `);
});

test("everything that a library throws is an error of the program", () => {
    const output = built({ words }, `
        import { broken, half, next } from "words";
        export function error(): void { broken("error"); }
        export function text(): void { broken("text"); }
        export function nothing(): void { broken("nothing"); }
        export function unfit(): string { return half(); }
        export function handled(): boolean { try { broken("nothing"); return false; } catch { return true; } }
        export function later(): void { let call = next(); call(); call(); }
    `, ["error", "text", "nothing", "handled", "later", "unfit"]);
    exercise(output, `
        for (const [name, message] of [["error", /^an error$/], ["text", /^a text$/], ["nothing", /./], ["later", /^again$/], ["unfit", /half of a surrogate pair/]]) {
            assert.throws(api[name], error => error instanceof Error && message.test(error.message), name);
        }
        assert.equal(api.handled(), true);
    `);
});

// The compiler refuses this until it can prove that calls of a function of the program do not overlap.
test("a function of the program cannot be given to a library yet, and the message says so", () => {
    built({ words }, 'import { run } from "words"; export function main(): void { run((text, count) => "a"); }', null, { reject: /LINK10 "run" .*calls can overlap is not supported yet/ });
});

test("a function is a value, and the function that calls the library is written once in a module", () => {
    const output = built({ words }, `
        import { show } from "words";
        function use(call: (value: string | null) => string | null, value: string): string { return call(value) ?? "none"; }
        export function twice(value: string): string { return use(show, show(value) ?? "none"); }
    `, ["twice"]);
    exercise(output, 'assert.equal(api.twice("a"), "a");');
    const file = text(output, output.manifest.entries[0].module);
    assert.equal(file.match(/^function show/gm).length, 1);
    assert.equal(file.match(/^import .*"words"/gm).length, 1);
});

test("a call that could mean something left out, and a name that is not there, are refused", () => {
    const types = "export declare function f(value: string): void; export declare function f(value: Map<string, string>): void; export declare class Box { size: number }";
    const packages = { sample: { types, code: "export const f = () => {};" } };
    const refused = (source, reject) => built(packages, source, null, { reject });
    refused('import { g } from "sample"; export function main(): void { g(); }', /LINK03/);
    refused('import { Box } from "sample"; export function main(): void { const box = new Box(); }', /LINK10.*not supported yet: classes/);
    refused('import { f } from "none"; export function main(): void { f(); }', /LINK07 .*There is no package none in node_modules\./);
    const output = built(packages, 'import { f } from "sample"; export function main(): void { f("a"); }', null);
    assert.deepEqual(output.manifest.bindings.map(row => [row.name, row.specifier]), [["f", "sample"]]);
});

test("the output has to load the package that was described", () => {
    const cwd = project({ words });
    writeFileSync(join(cwd, "main.ts"), 'import { Error } from "tsonic/resources"; import { version } from "words"; export function main(): void { if (version() !== "1.2") throw new Error("other"); }');
    // Another copy of the package is nearer to this output.
    const at = join(cwd, "inner/node_modules/words"), driver = resolve("dist/driver.js");
    mkdirSync(at, { recursive: true });
    for (const [name, content] of [["package.json", JSON.stringify({ name: "words", version: "2.0.0", type: "module", exports: { types: "./index.d.ts", default: "./index.js" } })], ["index.d.ts", words.types], ["index.js", words.code]]) {
        writeFileSync(join(at, name), content);
    }
    const { stderr } = run(cwd, [driver, "--out", "inner/out", "--app", "main.ts"], { status: 1 });
    assert.match(stderr, /^JS_PROVIDER version of \S+ is in a copy of words that the output cannot load\n$/);
    run(cwd, [driver, "--out", "outer/deep/out", "--app", "main.ts"]);
    assert.equal(execute(cwd, 'await import("./outer/deep/out/start.mjs");').stdout, "");
});
