import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compile, exercise } from "./support/project.mjs";

function fixture(root, names, worker) {
    const source = readFileSync(new URL("cost/" + root, import.meta.url), "utf8");
    const output = compile({[root]: source}, {root, names, worker});
    const js = readFileSync(output.cwd + "/out/" + output.modules[0], "utf8");
    assert.doesNotMatch(js, /\b(?:Proxy|Reflect|checkSource|TypeRef|originParameter)\b/);
    return {output, js};
}

test("cost controls cover ordinary and guarded operations before timing", () => {
    const {output, js} = fixture("loops.ts",
        ["scalar","guarded","indexed","location","specialized","dispatch","closure","cleanup"], false);
    assert.match(js, /\$index\(/);
    assert.match(js, /\$OverflowInt32\(/);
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
        const {output, js} = fixture("shared.ts", ["retain","upgrade"], worker);
        assert.equal(js.includes("BigUint64Array"), worker);
        assert.equal(js.includes("Atomics.compareExchange"), worker);
        exercise(output, `
            assert.equal(api.retain(100), 100);
            assert.equal(api.upgrade(100), 100);
        `);
    });
}

test("cost controls use real atomic storage and the worker mutex", () => {
    const {output, js} = fixture("worker.ts", ["atomic","locked"], true);
    assert.match(js, /Atomics\.wait/);
    assert.match(js, /Atomics\.notify/);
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
    const text = readFileSync(output.cwd + "/out/" + output.modules[0], "utf8");
    assert.match(text, /"code": 42/);
    assert.doesNotMatch(text, /\["code"\]:/);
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

test("private constants stay inside field comparisons even when other uses escape", () => {
    const source = `
        class Tag implements ImplicitlyCopyable {
            readonly code: uint32;
            constructor(code: uint32) { this.code = code; }
            matches(other: Tag): boolean { return this.code === other.code; }
            forward(other: Tag): Tag { return other; }
        }
        const value = new Tag(42);
        export function compare(x: Tag, y: Tag): boolean { return x.matches(value) && y.matches(value); }
        export function fresh(): Tag { return value; }
        export function through(x: Tag): Tag { return x.forward(value); }
    `;
    const output = compile({"main.ts": source}, {names:["compare", "fresh", "through"]});
    const text = readFileSync(output.cwd + "/out/" + output.modules[0], "utf8");
    assert.equal(text.match(/const \$constant\d+ = /g)?.length, 1);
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
