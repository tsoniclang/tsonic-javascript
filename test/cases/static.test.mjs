import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, text } from "../support/project.mjs";

test("an applied array extent is a number with no runtime call", () => {
    const source = [
        "function twice(n: uint32): uint32 { return n * 2; }",
        "function make<N extends comptime<uint32>>(): void { const width = twice(N); new int32[width](); }",
        "export function run(): void { make<4>(); }",
    ].join("\n");
    const output = compile({ "main.ts": source }, { names: ["run"] });
    const code = output.modules.map(name => text(output, name)).join("\n");
    assert.match(code, /new Array\(8\)/);
    assert.doesNotMatch(code, /twice/);
});
