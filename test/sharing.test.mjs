import assert from "node:assert/strict";
import { test } from "node:test";
import { foreign, input } from "./support/foreign.mjs";
import { compile, exercise, text } from "./support/project.mjs";

const point = readonly => `
    import { type int32, type ImplicitlyCopyable, type mut } from "tsonic/core";
    import { FixedArray } from "tsonic/collections";
    export class Point implements ImplicitlyCopyable { readonly x: int32; ${readonly ? "readonly " : ""}y: int32; constructor(x: int32, y: int32) { this.x = x; this.y = y; } }
`;
const all = output => output.modules.map(file => text(output, file)).join("\n");
const program = (source, names) => compile({ "main.ts": source }, { names });
const twice = `
    export class Two { readonly first: Point; readonly second: Point; constructor(first: Point, second: Point) { this.first = first; this.second = second; } }
    export function twice(p: Point): Two { return new Two(p, p); }
    export function sum(t: Two): int32 { return t.first.x * 1000 + t.first.y * 100 + t.second.x * 10 + t.second.y; }
`;

test("a value with only readonly fields is shared with outside code", () => {
    const output = program(point(true) + twice, ["twice", "sum"]);
    exercise(output, `
        const p = { x: 1, y: 2 }, two = api.twice(p);
        assert.deepEqual(two, { first: { x: 1, y: 2 }, second: { x: 1, y: 2 } });
        assert.equal(two.first, p); assert.equal(two.second, p);
        assert.equal(api.sum(two), 1212);
    `);
    assert.doesNotMatch(all(output), /copy/i);
});

test("a value with a field that is not readonly is copied for each owner", () => {
    exercise(program(point(false) + twice, ["twice", "sum"]), `
        const p = { x: 1, y: 2 }, two = api.twice(p);
        p.y = 7; two.first.y = 5;
        assert.deepEqual(two, { first: { x: 1, y: 5 }, second: { x: 1, y: 2 } });
        assert.equal(api.sum(two), 1512);
    `);
});

test("the object of a module constant leaves the program itself only if nobody may change it", () => {
    const source = point(true).replace("class Point", "class Fixed") + point(false).split("\n").find(line => line.includes("class Point")) + `
        class Forward {
            fixed(p: Fixed): Fixed { return p; }
            open(p: Point): Point { return p; }
        }
        const through = new Forward();
        const fixed = new Fixed(1, 2);
        const open = new Point(1, 2);
        export function oneFixed(): Fixed { return fixed; }
        export function otherFixed(p: Fixed): Fixed { return p.x === 1 ? fixed : p; }
        export function viaFixed(): Fixed { return through.fixed(fixed); }
        export function viaOpen(): Point { return through.open(open); }
        export function oneOpen(): Point { return open; }
        export function otherOpen(p: Point): Point { return p.x === 1 ? open : p; }
    `;
    exercise(program(source, ["oneFixed", "otherFixed", "oneOpen", "otherOpen", "viaFixed", "viaOpen"]), `
        const fixed = api.oneFixed();
        assert.equal(api.otherFixed(fixed), fixed);
        assert.equal(api.viaFixed(), fixed);
        const first = api.oneOpen(), second = api.otherOpen(first), third = api.viaOpen();
        assert.notEqual(first, third);
        first.y = 5;
        assert.equal(third.y, 2);
        second.y = 7;
        third.y = 9;
        assert.deepEqual([third.y, api.viaOpen().y], [9, 2]);
        assert.deepEqual([first.y, second.y, api.oneOpen().y, api.otherOpen(first).y], [5, 7, 2, 2]);
    `);
});

test("a readonly field does not make the changeable value in it fixed", () => {
    const source = point(false) + `
        export class Line implements ImplicitlyCopyable { readonly from: Point; constructor(from: Point) { this.from = from; } }
        export class Maybe implements ImplicitlyCopyable { readonly from: Point | null; constructor(from: Point | null) { this.from = from; } }
        export function lines(l: Line): FixedArray<Line, 2> { return new FixedArray<Line, 2>(l, l); }
        export function maybes(m: Maybe): FixedArray<Maybe, 2> { return new FixedArray<Maybe, 2>(m, m); }
    `;
    exercise(program(source, ["lines", "maybes"]), `
        const line = { from: { x: 1, y: 2 } }, lines = api.lines(line);
        line.from.y = 7; lines[0].from.y = 5;
        assert.deepEqual([lines[0].from.y, lines[1].from.y], [5, 2]);
        const maybe = { from: { x: 1, y: 2 } }, maybes = api.maybes(maybe);
        maybe.from.y = 7; maybes[0].from.y = 5;
        assert.deepEqual([maybes[0].from.y, maybes[1].from.y], [5, 2]);
        assert.equal(api.maybes({ from: null })[1].from, null);
    `);
});

test("a generic class is shared or copied by its closed type", () => {
    const source = `
        import { type int32, type ImplicitlyCopyable } from "tsonic/core";
        import { FixedArray } from "tsonic/collections";
        class Fixed implements ImplicitlyCopyable { readonly n: int32; constructor(n: int32) { this.n = n; } }
        class Open implements ImplicitlyCopyable { n: int32; constructor(n: int32) { this.n = n; } }
        export class Box<T extends ImplicitlyCopyable> implements ImplicitlyCopyable { readonly v: T; constructor(v: T) { this.v = v; } }
        export class Cell<T extends ImplicitlyCopyable> implements ImplicitlyCopyable { v: T; constructor(v: T) { this.v = v; } }
        function two<T extends ImplicitlyCopyable>(v: T): FixedArray<T, 2> { return new FixedArray<T, 2>(v, v); }
        export function fixed(v: Box<Fixed>): FixedArray<Box<Fixed>, 2> { return two(v); }
        export function open(v: Box<Open>): FixedArray<Box<Open>, 2> { return two(v); }
        export function cell(v: Cell<Fixed>): FixedArray<Cell<Fixed>, 2> { return two(v); }
    `;
    exercise(program(source, ["fixed", "open", "cell"]), `
        const shared = { v: { n: 1 } }, both = api.fixed(shared);
        assert.equal(both[0], shared); assert.equal(both[1], shared);
        const open = { v: { n: 1 } }, copies = api.open(open);
        open.v.n = 7; copies[0].v.n = 5;
        assert.deepEqual([copies[0].v.n, copies[1].v.n], [5, 1]);
        const cell = { v: { n: 1 } }, cells = api.cell(cell);
        cells[0].v = { n: 5 };
        assert.deepEqual([cells[0].v.n, cells[1].v.n], [5, 1]);
    `);
});

test("a value that the program changes itself is copied although outside code sees it", () => {
    exercise(program(point(false) + `
        function raise(p: mut<Point>): void { p.y += 1; }
        export function raised(p: Point): int32 { let q = p; raise(q); return p.y * 10 + q.y; }
    `, ["raised"]), `const p = { x: 1, y: 2 }; assert.equal(api.raised(p), 23); assert.equal(p.y, 2);`);
});

// The provider keeps what it has returned.
const provider = "export const kept = [];\nexport function make(n) { const p = { x: n, y: n }; kept.push(p); return p; }";
const made = `
    import { make } from "./foreign.js";
    export function both(n: int32): FixedArray<Point, 2> { const p = make(n); return new FixedArray<Point, 2>(p, p); }
    export function next(n: int32): int32 { const p = make(n); const q = p; const after = make(n + 1); return q.y * 10 + after.y; }
`;
const returned = readonly => foreign(point(readonly) + made, ["both", "next"], [{ name: "make", declaration: "make(n: int32): Point", arity: 1, parameters: [input] }],
    { provider, header: 'import type { int32 } from "tsonic/core";\nimport type { Point } from "./main.js";\n' });

test("an object that an external function returns is shared if nobody may change it", () => {
    exercise(returned(true), `
        import { kept } from "./provider.mjs";
        const both = api.both(3);
        assert.equal(both[0], kept[0]); assert.equal(both[1], kept[0]);
        assert.equal(api.next(4), 45);
    `);
});

test("an object that an external function returns is copied for each owner if it can change", () => {
    exercise(returned(false), `
        import { kept } from "./provider.mjs";
        const both = api.both(3);
        both[0].y = 5; kept[0].y = 7;
        assert.deepEqual([both[0].y, both[1].y], [5, 3]);
        assert.equal(api.next(4), 45);
    `);
});
