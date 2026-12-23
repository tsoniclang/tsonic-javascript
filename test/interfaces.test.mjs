import { test } from "node:test";
import { traced } from "./support/trace.mjs";

const common = `
    import { type int32, type ImplicitlyCopyable, is, move, type mut, type owned } from "tsonic/core";
    interface Shape { area(): int32; scaled(by: int32): int32; }
    interface Counter { next(this: mut<this>): int32; }
    interface Source<T> { read(): T; }
`;

test("a call through an interface runs the member of the class that is inside", () => {
    traced(common + `
        class Tile implements Shape { area(): int32 { return 4; } scaled(by: int32): int32 { return 4 * by; } }
        class Bar implements Shape {
            readonly n: int32; constructor(n: int32) { this.n = n; }
            scaled(by: int32): int32 { return this.n * by + 1; } area(): int32 { return this.n; }
        }
        function seen(s: Shape): int32 { return s.area() * 100 + s.scaled(2); }
        function kept(s: owned<Shape>): int32 { return seen(s); }
        function pick(n: int32): Shape { if (n === 0) return new Tile(); return new Bar(n); }
        function maybe(n: int32): Shape | null { return n < 0 ? null : pick(n); }
        export function read(n: int32): int32 { return seen(new Bar(n)); }
        export function owns(n: int32): int32 { return kept(new Bar(n)); }
        export function returned(n: int32): int32 { return seen(pick(n)); }
        export function chosen(flag: boolean): int32 { const s: Shape = flag ? new Tile() : new Bar(3); return seen(s); }
        export function absent(n: int32): int32 { const s = maybe(n); return s === null ? 7 : s.area(); }
    `, ["read", "owns", "returned", "chosen", "absent"], `
        assert.equal(api.read(3), 307); assert.equal(api.owns(5), 511);
        assert.deepEqual([0, 6].map(api.returned), [408, 613]);
        assert.deepEqual([true, false].map(api.chosen), [408, 307]);
        assert.deepEqual([-1, 0, 6].map(api.absent), [7, 4, 6]);
    `);
});

test("a change through an interface reaches the object inside", () => {
    traced(common + `
        class Steps implements Counter { n: int32; constructor(n: int32) { this.n = n; } next(this: mut<Steps>): int32 { this.n += 1; return this.n; } }
        class Twice implements Counter { n: int32; constructor(n: int32) { this.n = n; } next(this: mut<Twice>): int32 { this.n *= 2; return this.n; } }
        class Hold { counter: Counter; constructor(counter: owned<Counter>) { this.counter = move(counter); } }
        function advance(c: mut<Counter>): int32 { c.next(); return c.next(); }
        export function local(n: int32): int32 { let c: Counter = new Steps(n); const first = advance(c); return first * 100 + c.next(); }
        export function field(n: int32): int32 { let h = new Hold(new Twice(n)); advance(h.counter); return h.counter.next(); }
        export function replaced(n: int32): int32 { let h = new Hold(new Twice(n)); h.counter.next(); h.counter = new Steps(n); return advance(h.counter); }
    `, ["local", "field", "replaced"], `
        assert.equal(api.local(3), 506); assert.equal(api.field(3), 24); assert.equal(api.replaced(3), 5);
    `);
});

test("a generic class is seen through an interface", () => {
    traced(common + `
        class Cell<T extends ImplicitlyCopyable> implements Source<T> { v: T; constructor(v: T) { this.v = v; } read(): T { return this.v; } }
        class Pair<T extends ImplicitlyCopyable> implements Source<T> {
            first: int32; readonly second: T; constructor(first: owned<int32>, second: T) { this.first = first; this.second = second; } read(): T { return this.second; }
        }
        function number(s: Source<int32>): int32 { return s.read(); }
        function long(s: Source<string>): int32 { return s.read() === "text" ? 1 : 0; }
        function through<T extends Source<int32>>(v: T): int32 { return number(v); }
        export function numbers(n: int32): int32 { return number(new Cell<int32>(n)); }
        export function texts(): int32 { return long(new Cell<string>("text")) * 10 + long(new Cell<string>("other")); }
        export function both(n: int32): int32 { return number(new Pair<int32>(1, n)) * 10 + long(new Pair<string>(1, "text")); }
        export function bound(n: int32): int32 { const s: Source<int32> = new Cell<int32>(n); return through(new Pair<int32>(0, n + 1)) * 10 + through<Source<int32>>(s); }
    `, ["numbers", "texts", "both", "bound"], `
        assert.equal(api.numbers(8), 8); assert.equal(api.texts(), 10);
        assert.equal(api.both(2), 21); assert.equal(api.bound(2), 32);
    `);
});

test("the cleanup hook of an object behind an interface runs once", () => {
    traced(common + `
        class Mark implements Shape {
            readonly n: int32; constructor(n: int32) { this.n = n; } @drop end(this: mut<Mark>): void { note(this.n); }
            area(): int32 { return this.n; } scaled(by: int32): int32 { return this.n * by; }
        }
        class Around implements Shape {
            inner: Shape; constructor(inner: owned<Shape>) { this.inner = move(inner); } @drop end(this: mut<Around>): void { note(100); }
            area(): int32 { return this.inner.area() + 1; } scaled(by: int32): int32 { return this.inner.scaled(by); }
        }
        class Plain implements Shape { area(): int32 { return 0; } scaled(by: int32): int32 { return by; } }
        class Hold { shape: Shape; constructor(shape: owned<Shape>) { this.shape = move(shape); } }
        function taken(s: owned<Shape>): int32 { note(50); return s.area(); }
        function made(n: owned<int32>): Shape { if (n === 0) return new Plain(); return new Mark(n); }
        function maybe(n: owned<int32>): Shape | null { return n < 0 ? null : made(n); }
        function lent(s: Shape): int32 { return s.area(); }
        export function local(n: int32): int32 { const s: Shape = new Mark(n); const t = made(n + 1); note(9); return s.area() + t.area(); }
        export function loan(n: int32): int32 { const m = new Mark(n); const result = lent(m); note(9); return result; }
        export function moved(n: int32): int32 { const s = made(n); const result = taken(move(s)); note(9); return result; }
        export function early(n: int32): int32 { const s = made(1); if (n === 1) return taken(move(s)); return s.area() + 5; }
        export function field(n: int32): int32 { let h = new Hold(new Mark(n)); h.shape = new Mark(n + 1); note(9); return h.shape.area(); }
        export function nested(n: int32): int32 { const s: Shape = new Around(new Mark(n)); return s.area(); }
        export function absent(n: int32): int32 { const s = maybe(n); return s === null ? 7 : s.area(); }
        export function fails(n: int32): int32 { const s = made(3); return 6 / n + s.area(); }
    `, ["local", "loan", "moved", "early", "field", "nested", "absent", "fails"], `
        assert.equal(api.local(1), 3); events(9, 2, 1);
        assert.equal(api.loan(4), 4); events(9, 4);
        assert.equal(api.moved(4), 4); events(50, 4, 9); assert.equal(api.moved(0), 0); events(50, 9);
        assert.equal(api.early(1), 1); events(50, 1); assert.equal(api.early(0), 6); events(1);
        assert.equal(api.field(1), 2); events(1, 9, 2);
        assert.equal(api.nested(5), 6); events(100, 5);
        assert.deepEqual([-1, 0, 6].map(api.absent), [7, 0, 6]); events(6);
        assert.equal(api.fails(2), 6); events(3); assert.throws(() => api.fails(0)); events(3);
    `);
});

test("methods with the names of the parts of an interface value", () => {
    traced(common + `
        interface Part { value(): int32; key(by: int32): int32; release(): int32; constructor_(): int32; }
        class Low implements Part {
            n: int32;
            constructor(n: int32) { this.n = n; }
            value(): int32 { return this.n; }
            key(by: int32): int32 { return this.n * by; }
            release(): int32 { return this.n + 1; }
            constructor_(): int32 { return this.n + 2; }
        }
        class High implements Part {
            log: mut<Low>;
            constructor(log: mut<Low>) { this.log = log; }
            value(): int32 { return 100; }
            key(by: int32): int32 { return 100 * by; }
            release(): int32 { return 101; }
            constructor_(): int32 { return 102; }
            @drop end(this: mut<High>): void { this.log.n += 1000; }
        }
        function all(part: Part): int32 { return part.value() + part.key(2) + part.release() + part.constructor_(); }
        export function low(): int32 { const part: Part = new Low(5); return all(part); }
        export function high(): int32 { let log = new Low(0); { const part: Part = new High(log); all(part); } return log.n; }
    `, ["low", "high"], `assert.deepEqual([api.low(), api.high()], [28, 1000]);`);
});
