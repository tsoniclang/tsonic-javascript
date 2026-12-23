import { constantPrograms } from "./programs/constants.mjs";
import { collectionPrograms } from "./programs/collections.mjs";
import { genericPrograms } from "./programs/generics.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { compileClient } from "@tsonic/host/build";
import { formats } from "../scripts/target-sources.mjs";
import { store } from "./project/build.mjs";
import { apply, choosePlace, conditional, counter, fibonacci, finish, inspect, loop, main, math, nested, projected, release,
    returned, sum } from "./programs/sources.mjs";

let api;

before(async () => {
    api = await compileClient("test/programs/source.ts", { contracts: [formats()], roots: ["src/index.ts"] });
});

async function emit(text, { application = false, dependency = null } = {}) {
    const source = dependency === null ? null : Buffer.from(dependency);
    const checked = api.check(Buffer.from(text), source, application);
    assert.deepEqual([checked.issue, checked.limit, checked.diagnostics], [null, null, []]);
    assert.ok(checked.program);
    const options = api.createOptions(false);
    if (!application) api.selectName(options, 0, "run");
    const emission = api.emitJavaScript(checked.program, options);
    assert.equal(emission.diagnostic, null);
    const project = emission.project;
    const path = await store(project);
    return { project, path };
}

async function library(text, dependency = null) {
    const { project, path } = await emit(text, { dependency });
    assert.deepEqual(project.exports.map(entry => entry.name), ["run"]);
    assert.equal(project.launcher, null);
    const { run } = await import(path(project.exports[0].module));
    return { run, project };
}

test("an expression ends at a call that never returns, and the values before it are computed", async () => {
    const { run } = await library(`
        import { Error } from "tsonic/resources";
        function stop(): never { throw new Error("stop"); }
        function next(count: mut<int32>): int32 { count += 1; return count; }
        function two(a: int32, b: int32): int32 { return a * 10 + b; }
        function part(kind: int32, count: mut<int32>): int32 {
            if (kind === 0) return two(next(count), stop());
            if (kind === 1) return next(count) + (kind === 1 ? two(next(count), stop()) : 2);
            return two(next(count), kind === 2 ? stop() : next(count));
        }
        export function run(kind: int32): int32 {
            let count: int32 = 0;
            try { return part(kind, count); } catch { return -count; }
        }
    `);
    assert.deepEqual([0, 1, 2, 3].map(run), [-1, -2, -1, 12]);
});

test("source arithmetic, nested calls, continue, break, recursion and a while loop run as modules", async () => {
    const inputs = [
        ["export function run(): int32 { return 6 * 7; }", [], 42],
        [sum, [], 50], [fibonacci, [10], 55], [loop, [15], 15],
    ];
    for (const [text, args, expected] of inputs) {
        const { run, project } = await library(text);
        assert.equal(run(...args), expected);
        assert.equal(project.files.length, 1);
        assert.deepEqual(project.runtime, []);
    }
});

test("imported calls pass a literal, a named value and a computation without the unused export", async () => {
    const { run, project } = await library(apply, math);
    assert.equal(run(4), 20);
    assert.equal(project.files.length, 2);
    assert.deepEqual(project.runtime, []);
});

test("short circuit skips a failing expression and the taken path reports its source", async () => {
    const { run, project } = await library(conditional);
    assert.deepEqual(project.runtime, ["fault.mjs"]);
    assert.equal(run(false), "ok");
    const start = conditional.indexOf("1 / 0");
    assert.throws(() => run(true), {
        name: "RangeError", category: "ZeroDivisor", packageInstance: "app", source: "entry.ts", start, end: start + 5,
    });
});

test("an application enters main through the emitted launcher", async () => {
    const { project, path } = await emit(main, { application: true });
    assert.ok(project.launcher);
    assert.ok(project.files.some(file => file.path === project.launcher));
    const output = execFileSync(process.execPath, [fileURLToPath(path(project.launcher))], { timeout: 5000 });
    assert.equal(output.length, 0);
});

test("a constructor, static method and mutable receiver agree on input order", async () => {
    const { run } = await library(counter);
    assert.equal(run(40), 42);
    assert.equal(run(-2), 0);
});

test("a nested store survives a move into an owned parameter", async () => {
    const { run } = await library(nested);
    assert.equal(run(41), 42);
    assert.equal(run(0), 1);
});

test("cleanup reaches an owned field exactly once on either exit", async () => {
    const { run } = await library(release);
    assert.equal(run(false), 1);
    assert.equal(run(true), 1);
});

test("an owned method receiver discharges the finish obligation", async () => {
    const { run } = await library(finish);
    assert.equal(run(), 42);
});

test("writing through a returned mutable place changes the original field", async () => {
    const { run } = await library(returned);
    assert.equal(run(40), 42);
    assert.equal(run(1), 3);
});

test("a conditional returned place preserves the selected storage on both paths", async () => {
    const { run } = await library(choosePlace);
    assert.equal(run(true), 508);
    assert.equal(run(false), 310);
});

test("a projected read of either receiver leaves a sibling writable", async () => {
    const { run } = await library(projected);
    assert.equal(run(true), 4);
    assert.equal(run(false), 7);
});

test("a condition releases its temporary before branching and a discarded place stays owned", async () => {
    const { run } = await library(inspect);
    assert.equal(run(true), 1);
    assert.equal(run(false), 12);
});

collectionPrograms(library);
genericPrograms(library);
constantPrograms(library);
