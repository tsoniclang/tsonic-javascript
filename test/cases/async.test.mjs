import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, exercise, run, text } from "../support/project.mjs";
import { traced } from "../support/trace.mjs";

const build = (source, options) => compile({ "main.ts": source }, { names: ["run"], ...options });
const plain = 'async function save(): Task<int32> { return 3; }\n';
const sourceOf = output => output.modules.map(name => text(output, name)).join("\n");

test("a live task must be awaited or given away before ordinary release", () => {
    for (const body of [
        "const pending = save();", "let first = save(); first = save(); return move(first);",
        "const pending = save(); move(pending);",
    ]) {
        const type = body.includes("return") ? "Task<int32>" : "void";
        const { stderr } = build(plain + 'export function run(): ' + type + ' {\n    ' + body + '\n}', { reject: /JS_ASYNC01/ });
        assert.match(stderr, /Await this task/);
        assert.match(stderr, /main.ts:3:/);
    }
});

test("only a callable property of the emitted object participates in promise resolution", () => {
    for (const source of [
        plain + 'export async function run(): Task<Task<int32>> { return save(); }',
        plain + 'export async function* run(): AsyncSequence<Task<int32>> { yield save(); }',
        'class Box { then: () => int32; constructor() { this.then = () => 7; } } export async function run(): Task<Box> { return new Box(); }',
        'interface View { then(): int32; } class Box implements View { then(): int32 { return 7; } } export async function run(): Task<View> { return new Box(); }',
    ]) build(source, { reject: /JS_ASYNC02/ });
    const output = build('class Plain { then(): int32 { return 7; } } async function make(): Task<Plain> { return new Plain(); } export async function run(): Task<int32> { const p = await make(); return p.then(); }');
    exercise(output, 'assert.equal(await api.run(), 7);');
});

test("a sequence with an input to release cannot be abandoned before its first next", () => {
    build(`
        class Box { @drop end(this: mut<Box>): void {} }
        async function* rows(item: owned<Box>): AsyncSequence<int32> { yield 1; }
        export function run(): void { const pending = rows(new Box()); }
    `, { reject: /JS_ASYNC03/ });
});

test("an observer protects a stored input while another task takes a turn", () => {
    const direct = build(plain + 'export async function run(): Task<int32> { return await save(); }');
    assert.match(sourceOf(direct), /async function run\(/);
    assert.doesNotMatch(sourceOf(direct), /observed|\.catch\(|startTask/);
    assert.deepEqual(direct.runtime, []);
    const output = build(`
        async function fails(): Task<int32> { throw new Error("early"); }
        async function waits(n: owned<int32>): Task<int32> { return n; }
        async function both(a: owned<Task<int32>>, b: owned<Task<int32>>): Task<int32> {
            const n = await move(b);
            try { return await move(a); } catch { return n; }
        }
        export async function run(): Task<int32> { return await both(fails(), waits(20)); }
    `);
    assert.equal(sourceOf(output).match(/observed\(/g)?.length, 2);
    exercise(output, 'assert.equal(await api.run(), 20);');
});

test("the abandoned task finishes on an exceptional exit and releases a late result", () => {
    traced(`
        class Box { @drop end(this: mut<Box>): void { note(3); } }
        async function tick(): Task<void> {}
        async function make(): Task<Box> { await tick(); note(2); return new Box(); }
        export function run(): void { const t = make(); note(1); throw new Error("caller"); }
    `, ["run"], `
        assert.throws(() => api.run(), /caller/); events(1);
        await new Promise(setImmediate); events(2, 3);
    `);
});

test("for await waits for return and preserves the error of the loop body", () => {
    const output = traced(`
        async function* rows(): AsyncSequence<int32> {
            try { yield 3; } finally { note(4); throw new Error("closing"); }
        }
        export async function run(throws: boolean): Task<void> {
            for await (const item of rows()) {
                note(item);
                if (throws) throw new Error("body");
                break;
            }
        }
    `, ["run"], `
        for (const flag of [true, false]) {
            await assert.rejects(api.run(flag), {message: flag ? "body" : "closing"});
            events(3, 4);
        }
    `);
    assert.match(sourceOf(output), /for await \(const /);
    assert.doesNotMatch(sourceOf(output), /\.return\(/);
});

test("a background error is uncaught even after main returned", () => {
    const output = compile({ "main.ts": 'async function bad(): Task<void> { throw new Error("background failed"); } export function main(): void { bad(); }' });
    assert.doesNotMatch(sourceOf(output), /observed|\.catch\(/);
    assert.match(run(output.cwd, ["out/start.mjs"], { status: 1 }).stderr, /Error: background failed/);
});

test("an unreachable operation creates no async diagnostic, observer or suspension", () => {
    const output = build(`
        const SLOW: boolean = false;
        async function slow(): Task<int32> { return 2; }
        async function nested(): Task<Task<int32>> { return slow(); }
        async function* stream(): AsyncSequence<int32> { yield 7; }
        export async function run(): Task<int32> {
            if (SLOW) {
                slow();
                const t = slow();
                for await (const item of stream()) { await slow(); }
                return await await nested();
            }
            return SLOW ? await slow() : 1;
        }
    `);
    assert.doesNotMatch(sourceOf(output), /\b(?:slow|nested|stream|observed)\(|\bawait\b/);
    exercise(output, 'assert.equal(await api.run(), 1);');
});
