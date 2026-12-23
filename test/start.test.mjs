import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { moduleOf } from "./support/foreign.mjs";
import { run } from "./support/project.mjs";

// How a program begins and ends: with a `main` that gives nothing, and with one that gives a task. The rules are in part 15,
// section 2, of the low-level design of the compiler.
const native = `
    export function note(code) { console.log(code); }
    export function later(n) { return { take(receive) { setTimeout(() => receive({ ok: true, value: n }), 5); }, close() {} }; }
    export function never() { return { take() {}, close() {} }; }
`;
const declared = moduleOf("events", [{ declaration: "note(code: int32): void", rules: { inputs: [{ escapes: "no" }] } },
    { declaration: "later(n: int32): Task<int32>", rules: { inputs: [{ escapes: "no" }] } }, { declaration: "never(): Task<int32>", rules: { inputs: [] } }]);
const common = `import { note, later, never } from "./events.js";
class Token { id: int32; constructor(n: int32) { this.id = n; } @drop dispose(this: mut<Token>): void { note(this.id); } }
`;

// Builds the program and starts it, on the main thread or in a worker.
function started(main, status, worker) {
    mkdirSync(resolve(".temp"), { recursive: true });
    const at = mkdtempSync(resolve(".temp/start-"));
    for (const [path, text] of Object.entries({ ...declared, "events.mjs": native, "main.ts": common + main })) writeFileSync(join(at, path), text);
    run(at, [resolve("dist/driver.js"), ...worker ? ["--worker"] : [], "--out", "out", "--app", "main.ts"]);
    return run(at, ["out/start.mjs"], { status });
}

for (const worker of [false, true]) {
    const where = worker ? " in a worker" : "";

    test("a main that gives a task ends when the task ends" + where, () => {
        const { stdout } = started(`export async function main(): Task<void> { const held = new Token(1); note(await later(2)); note(await later(3)); }`, 0, worker);
        assert.equal(stdout, "2\n3\n1\n");
        const plain = started(`async function body(): Task<void> { note(await later(5)); }\nexport function main(): Task<void> { note(4); return body(); }`, 0, worker);
        assert.equal(plain.stdout, "4\n5\n");
    });

    test("an error of main ends the program in the same way before, at and after the first wait" + where, () => {
        const fail = 'const held = new Token(1); throw new Error("own");';
        const programs = ["export function main(): void { " + fail + " }", "export async function main(): Task<void> { " + fail + " }",
            "export async function main(): Task<void> { note(await later(2)); " + fail + " }",
            "function early(): boolean { return true; }\nasync function rest(): Task<void> { note(9); }\nexport function main(): Task<void> { if (early()) { " + fail + " } return rest(); }"];
        const [first, ...others] = programs.map(program => started(program, 1, worker));
        const said = text => text.split("\n").filter(line => line.includes("Error: own"));
        assert.deepEqual([first.stdout, ...others.map(row => row.stdout)], ["1\n", "1\n", "2\n1\n", "1\n"]);
        assert.equal(said(first.stderr).length, 1);
        for (const { stderr } of others) assert.deepEqual(said(stderr), said(first.stderr));
    });

    test("a wait that nothing can end gives code 13" + where, () => {
        const { stdout } = started("export async function main(): Task<void> { note(1); note(await never()); }", 13, worker);
        assert.equal(stdout, "1\n");
    });
}
