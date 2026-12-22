import assert from "node:assert/strict";
import test from "node:test";
import { compile, exercise } from "./support/project.mjs";

const run = "export function run(): int32 { return 1; }";

test("R458: a library exports functions of its root", () => {
    const refuse = (files, name) => compile(files, { names: ["run", name], reject: /JS_ROOT Missing concrete function export/ });
    refuse({ "main.ts": run }, "absent");
    refuse({ "main.ts": run + "function local(): int32 { return 2; }" }, "local");
    refuse({ "main.ts": run + "export class Box { size(): int32 { return 2; } }" }, "size");
    refuse({ "main.ts": run + "export function same<T>(value: owned<T>): T { return move(value); }" }, "same");
    refuse({ "main.ts": run, "other.ts": "export function other(): int32 { return 2; }" }, "other");
});

test("R458: an application starts at its main and exports nothing else", () => {
    const { manifest } = compile({ "main.ts": run + "export function main(): void { run(); }" });
    assert.deepEqual(manifest.entries.map(entry => entry.name), ["main"]);
});

test("R459: an exported name selects one function, once", () => {
    const sizes = "export function size(value: int32): int32 { return value; } export function size(value: boolean): int32 { return 2; }";
    compile({ "main.ts": sizes }, { names: ["size"], reject: /JS_NAME Several concrete entries for export size/ });
    compile({ "main.ts": run }, { names: ["run", "run"], reject: /main\.ts@\d+ JS_NAME Several selected entries export run/ });
});

test("R459: a function can have several exported names", () => {
    const output = compile({ "main.ts": run + "export { run as again };" }, { names: ["run", "again"] });
    exercise(output, "assert.equal(api.run() + api.again(), 2);");
});
