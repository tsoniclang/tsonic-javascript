import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compile, execute, exercise, text } from "../support/project.mjs";

function fixture(root, names, worker) {
    const source = readFileSync(new URL("./" + root, import.meta.url), "utf8");
    const output = compile({[root]: source}, {root, names, worker});
    // The output does not look at types while it runs.
    for (const file of [...output.modules, ...output.runtime.map(name => "runtime/" + name)]) {
        assert.doesNotMatch(text(output, file), /\b(?:Proxy|Reflect|checkSource|TypeRef|originParameter)\b/);
    }
    return output;
}

test("cost controls cover ordinary and guarded operations before timing", () => {
    const output = fixture("loops.ts",
        ["scalar","guarded","indexed","location","specialized","dispatch","closure","cleanup"], false);
    // The measured programs contain the checks.
    assert.match(text(output, output.modules[0]), /\bthrow bounds\(/);
    assert.match(text(output, output.modules[0]), /\bthrow overflow\(/);
    exercise(output, `
        const row = [1,2,3,4,5,6,7,8];
        assert.equal(api.scalar(9), 36);
        assert.equal(api.guarded(9), 28);
        assert.equal(api.indexed(9, row), 37);
        assert.equal(api.location(9), 36);
        assert.equal(api.specialized(9), 45);
        assert.equal(api.dispatch(9, true), 45);
        assert.equal(api.dispatch(9, false), 54);
        assert.equal(api.closure(9, 2), 54);
        assert.equal(api.cleanup(9), 9);
    `);
});

for (const worker of [false, true]) {
    test("cost controls cover retain and weak upgrade with worker=" + worker, () => {
        const output = fixture("shared.ts", ["retain","upgrade"], worker);
        // Only a worker pays for shared memory.
        assert.deepEqual(output.runtime, worker ? ["atomic.mjs", "shared-worker.mjs"] : ["shared.mjs"]);
        exercise(output, `
            assert.equal(api.retain(100), 100);
            assert.equal(api.upgrade(100), 100);
        `);
    });
}

test("the loops over maps do what the controls do", () => {
    const output = fixture("maps.ts", ["counted","walked","thinned","collected"], false);
    exercise(output, `
        import * as control from ${JSON.stringify(new URL("./control.mjs", import.meta.url).href)};
        for (const name of ["counted", "walked", "thinned", "collected"]) for (const n of [0, 1, 64, 111, 5000]) assert.equal(api[name](n), control[name](n), name + n);
    `);
});

test("cost controls use real atomic storage and the worker mutex", () => {
    const output = fixture("worker.ts", ["atomic","locked"], true);
    assert.deepEqual(output.runtime, ["atomic.mjs", "fault.mjs", "mutex-worker.mjs"]);
    exercise(output, `
        assert.equal(api.atomic(100), 100);
        assert.equal(api.locked(100), 100);
    `);
});

test("literal names stay ordinary data, including a field named __proto__", () => {
    const output = compile({"main.ts":`
        class Row implements ImplicitlyCopyable {
            __proto__: int32;
            code: int32;
            constructor(n:int32) { this.__proto__ = n; this.code = n; }
        }
        const item = new Row(42);
        export function fresh():Row { return item; }
        export function twice(row:Row):Row { return row; }
    `}, {names:["fresh","twice"]});
    // A computed name costs time in an object literal. Only this one needs it.
    assert.match(text(output, output.modules[0]), /\["__proto__"\]:/);
    assert.doesNotMatch(text(output, output.modules[0]), /\["code"\]:/);
    exercise(output, `
        const row = api.fresh();
        const other = api.twice(row);
        row.code = 0;
        for (const value of [row, other, api.fresh()]) {
            assert.equal(Object.getPrototypeOf(value), Object.prototype);
            assert.ok(Object.hasOwn(value, "__proto__"));
            assert.equal(value.__proto__, 42);
        }
        assert.equal(other.code, 42);
        assert.equal(api.fresh().code, 42);
    `);
});

const escaping = field => `
        class Tag implements ImplicitlyCopyable {
            ${field}: uint32;
            constructor(code: uint32) { this.code = code; }
            matches(other: Tag): boolean { return this.code === other.code; }
            forward(other: Tag): Tag { return other; }
        }
        const value = new Tag(42);
        export function compare(x: Tag, y: Tag): boolean { return x.matches(value) && y.matches(value); }
        export function fresh(): Tag { return value; }
        export function through(x: Tag): Tag { return x.forward(value); }
    `;

// The object is written once, and a comparison reads it without a copy.
function escaped(field) {
    const output = compile({"main.ts": escaping(field)}, {names:["compare", "fresh", "through"]});
    const written = text(output, output.modules[0]);
    assert.equal(written.match(/\bcode: 42\b/g)?.length, 1);
    assert.doesNotMatch(written.match(/^function compare\([^]*?^}/m)[0], /copy|code:/);
    return output;
}

test("a private constant that outside code may not change is the same object everywhere", () => {
    exercise(escaped("readonly code"), `
        const x = api.fresh();
        assert.equal(api.through(x), x);
        assert.equal(api.fresh(), x);
        assert.equal(api.compare(x, { code: 42 }), true);
        assert.equal(api.compare(x, { code: 7 }), false);
    `);
});

test("private constants stay inside field comparisons even when other uses escape", () => {
    const output = escaped("code");
    exercise(output, `
        const x = api.fresh();
        const y = api.through(x);
        assert.notEqual(x, y);
        assert.equal(api.compare(x, y), true);
        x.code = y.code = 0;
        assert.equal(api.compare(x, y), false);
        assert.equal(api.compare(api.fresh(), api.through(x)), true);
        assert.equal(api.fresh().code, 42);
        assert.equal(api.through(x).code, 42);
    `);
});

test("a repeated async call takes at most 1.2 times native async", context => {
    const output = compile({"main.ts": `
        async function chain(depth: int32, n: int32): Task<int32> {
            const a = n * 3;
            const b = n ^ depth;
            if (depth === 0) return n;
            const v = await chain(depth - 1, n + 1);
            return (v + a % 1000 + b + n) % 100000;
        }
        export async function run(depth: int32, count: int32): Task<float64> {
            let sum = 0.0;
            for (let i: int32 = 0; i < count; i += 1) {
                const item = await chain(depth, i % 1000);
                sum += float64(item);
            }
            return sum;
        }
    `}, { names: ["run"] });
    const code = text(output, output.modules[0]);
    assert.equal(code.match(/^async function /gm)?.length, 2, code);
    assert.doesNotMatch(code, /observed|startTask|function\*/);
    const path = "./out/" + output.manifest.exports[0].module;
    const { stdout } = execute(output.cwd, `
        import assert from "node:assert/strict";
        import { run } from "${path}";
        async function chain(depth, n) {
            const a = n * 3, b = n ^ depth;
            if (depth === 0) return n;
            const v = await chain(depth - 1, n + 1);
            return (v + a % 1000 + b + n) % 100000;
        }
        async function direct(depth, count) {
            let sum = 0;
            for (let i = 0; i < count; i++) sum += await chain(depth, i % 1000);
            return sum;
        }
        for (const depth of [1, 11]) {
            const count = depth === 1 ? 60000 : 12000;
            const expected = await direct(depth, count);
            const times = [[], []];
            for (let i = 0; i < 11; i++) for (const j of [i % 2, 1 - i % 2]) {
                const start = performance.now();
                const sum = await (j ? run(depth, count) : direct(depth, count));
                if (i >= 2) times[j].push((performance.now() - start) * 1e6 / count);
                assert.equal(sum, expected);
            }
            const [plain, ours] = times.map(rows => rows.sort((a,b) => a-b)[4]);
            console.log(depth + 1, "levels in ns", ours, "native", plain);
            assert.ok(ours <= 1.2 * plain, JSON.stringify(times));
        }
    `);
    context.diagnostic(stdout.trim());
});
