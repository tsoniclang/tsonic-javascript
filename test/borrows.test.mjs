import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compile, exercise } from "./support/project.mjs";
import { traced } from "./support/trace.mjs";
import { check } from "./support/checked.mjs";

test("short circuit, coalescing and assignment execute only the reached operands in order", () => {
    traced(`
        import { FixedArray } from "tsonic/collections";
        function event(): boolean { note(1); return true; }
        function fallback(): int32 { note(2); return 2; }
        export function branch(flag: boolean, item: int32 | null): int32 {
            if (flag && event()) note(3);
            if (flag || event()) note(4);
            return item ?? fallback();
        }
        class Buffer {
            data: FixedArray<int32, 2>;
            constructor() { this.data = new FixedArray<int32, 2>(10, 20); }
        }
        function base(b: mut<Buffer>, d: int32): mut<Buffer, b> {
            note(1); const result = 1 / d; return b;
        }
        function index(i: uint32): uint32 { note(2); return i; }
        function value(n: int32): int32 { note(3); return 12 / n; }
        export function set(b: mut<Buffer>, i: uint32, d: int32, n: int32, add: boolean): void {
            if (add) base(b, d).data[index(i)] += value(n);
            else base(b, d).data[index(i)] = value(n);
        }
    `, ["branch", "set"], `
        assert.equal(api.branch(false, null), 2); events(1, 4, 2);
        assert.equal(api.branch(true, 0), 0); events(1, 3, 4);
        for (const add of [false, true]) {
            const b = {data:new Int32Array([10, 20])};
            const division = {category:"ZeroDivisor"};
            assert.throws(() => api.set(b, 1, 0, 0, add), division); events(1);
            assert.throws(() => api.set(b, 2, 1, 0, add), {category:"Bounds"}); events(1, 2);
            assert.throws(() => api.set(b, 1, 1, 0, add), division); events(1, 2, 3);
            assert.deepEqual([...b.data], [10, 20]);
            api.set(b, 1, 1, 3, add); events(1, 2, 3);
            assert.deepEqual([...b.data], [10, add ? 24 : 4]);
        }
    `);
});

test("a mutable result selects actual caller storage, and the parent resumes after a reborrow", () => {
    const source = `
        class Pair {
            left: int32; right: int32;
            constructor() { this.left = 40; this.right = 17; }
            select(this: mut<Pair>, other: mut<int32>, take: boolean): mut<int32, this | other> {
                if (take) return this.left;
                return other;
            }
            read(): int32 { return this.left; }
            consume(this: owned<Pair>): int32 { this.left += 1; return this.left; }
        }
        function child(x: mut<int32>): mut<int32> { return x; }
        function add(x: mut<int32>): void { x += 1; }
        export function run(a: mut<Pair>, b: mut<Pair>, take: boolean): int32 {
            let parent: mut<int32> = a.select(b.right, take);
            let part: mut<int32> = child(parent);
            add(part);
            parent += 1;
            b.left += 1;
            return a.read();
        }
        export function consume(): int32 { const p = new Pair(); return move(p).consume(); }
    `;
    exercise(compile({ "main.ts": source }, { names: ["run", "consume"] }), `
        for (const take of [false, true]) {
            const a = {left:40, right:17}, b = {left:4, right:10};
            assert.equal(api.run(a, b, take), take ? 42 : 40);
            assert.deepEqual(a, {left: take ? 42 : 40, right:17});
            assert.deepEqual(b, {left:5, right:take ? 10 : 12});
        }
        assert.equal(api.consume(), 41);
    `);
});

test("a handler sees the written payload before the exact whole-slot clear", () => {
    const source = `
        class Box {
            value: int32 | null;
            other: int32;
            constructor() { this.value = 41; this.other = 3; }
        }
        function increment(x: mut<int32>, d: int32): void { x += 1; const y = x / d; }
        function clear(x: mut<int32 | null>): void { x = null; }
        function project(x: mut<int32>): mut<int32> { return x; }
        export function change(box: mut<Box>, d: int32): int32 {
            if (box.value === null) return -1;
            try { increment(box.value, d); }
            catch (error) { return box.value ?? -2; }
            clear(box.value);
            return 0;
        }
        export function staged(box: mut<Box>): int32 {
            if (box.value === null) return -1;
            let held: mut<int32> = project(box.value);
            held += 1;
            box.other += 1;
            const result = held;
            clear(box.value);
            return result;
        }
    `;
    exercise(compile({ "main.ts": source }, { names: ["change", "staged"] }), `
        const box = {value:41, other:3};
        assert.equal(api.change(box, 0), 42);
        assert.deepEqual(box, {value:42, other:3});
        assert.equal(api.change(box, 1), 0);
        assert.deepEqual(box, {value:null, other:3});
        assert.equal(api.change(box, 0), -1);
        box.value = 41;
        assert.equal(api.staged(box), 42);
        assert.deepEqual(box, {value:null, other:4});
    `);
});

test("two distant constant indices are separate grants even in a large fixed array", () => {
    const source = `
        import { FixedArray } from "tsonic/collections";
        function edit(a: mut<int32>, b: mut<int32>): void { a += 1; b += 2; }
        export function change(a: mut<FixedArray<int32, 65536>>): void { edit(a[2], a[65000]); }
    `;
    exercise(compile({ "main.ts": source }, { names: ["change"] }), `
        const values = new Int32Array(65536);
        api.change(values);
        assert.equal(values[2], 1);
        assert.equal(values[65000], 2);
        assert.equal(values.reduce((sum, x) => sum + x, 0), 3);
    `);
});

test("readers borrow caller storage and moved closures keep their own snapshot", () => {
    const source = `
        class Pixel {
            red: int32;
            constructor(n: int32) { this.red = n; }
        }
        function reader(pixel: Pixel): () => int32 { return () => pixel.red; }
        function snapshot(value: owned<int32>): () => int32 { return move(() => value); }
        function run(f: () => int32): int32 { return f(); }
        export function choose(first: boolean): int32 {
            if (first) return run(() => 1);
            return run(() => 2);
        }
        export function read(n: int32): int32 {
            const p = new Pixel(n);
            const f = reader(p);
            const g = snapshot(n);
            return run(f) + run(g);
        }
        export function main(): void {}
    `;
    const files = { "main.ts": source };
    const program = check(files);
    const entries = program.entries();
    const runs = Array.from({ length: entries.count() }, (_, i) => program.entry(entries.at(i)).value())
        .filter(e => e.name() === "run");
    assert.equal(runs.length, 1);
    const unit = program.source(program.root().module()).value();
    const child = node => unit.node(node).value().children().at(0);
    const invocation = program.use(child(child(runs[0].body())), runs[0].context()).value();
    assert.equal(invocation.endpoint(), "CallableValueEndpoint");
    assert.equal(program.use(invocation.callee(), runs[0].context()).value().kind(), "ParameterRead");
    exercise(compile(files, { names: ["choose", "read"] }), `
        assert.equal(api.choose(true), 1);
        assert.equal(api.choose(false), 2);
        assert.equal(api.read(21), 42);
    `);
});

test("effectful callback selection precedes arguments, and exclusive captures survive a fault", () => {
    traced(`
        function plus(n: int32): int32 { note(3); return n + 1; }
        function callee(): (n: int32) => int32 { note(1); return plus; }
        function input(): int32 { note(2); return 41; }
        export function order(): int32 { return callee()(input()); }
        function invoke(action: mut<() => int32>): int32 { return action(); }
        export function edit(n: int32): int32 {
            let state: int32 = 41;
            let action = (): int32 => { state += 1; return state / n; };
            try { return invoke(action); } catch (fault) { return state; }
        }
    `, ["order", "edit"], `
        assert.equal(api.order(), 42); events(1, 2, 3);
        assert.equal(api.edit(2), 21);
        assert.equal(api.edit(0), 42);
    `);
});

test("a named callback and a contextual arrow forward the same live view", () => {
    const source = `
        class View {
            value: borrow<int32, x>;
            constructor(x: int32) { this.value = x; }
        }
        function app<T>(f: (v: owned<T>) => T, x: owned<T>): origins<T, x> { return f(move(x)); }
        function pass(v: owned<View>): View { return move(v); }
        export function named(y: int32): int32 {
            const view = app(pass, new View(y));
            return view.value;
        }
        export function arrow(y: int32): int32 {
            const view = app((v) => move(v), new View(y));
            return view.value;
        }
    `;
    exercise(compile({ "main.ts": source }, { names: ["named", "arrow"] }), `
        assert.equal(api.named(42), 42);
        assert.equal(api.arrow(17), 17);
    `);
});

test("example selector writes through a callable return and uses one addressable channel", () => {
    const source = readFileSync(new URL("../examples/selector.ts", import.meta.url), "utf8");
    const output = compile({ "main.ts": source }, { names: ["amplify"] });
    assert.deepEqual(output.manifest.entries[0].parameters, ["Cell", "Direct"]);
    exercise(output, `
        const channel = { level: 3 };
        const slot = [channel];
        api.amplify(slot, 39);
        assert.equal(slot[0], channel);
        assert.equal(channel.level, 42);
    `);
});

test("replacement through a returned location is visible on the throwing edge", () => {
    const source = `
        class Token {
            n: int32;
            constructor(n: int32) { this.n = n; }
        }
        class Slot {
            item: Token;
            other: int32;
            constructor() { this.item = new Token(41); this.other = 9; }
        }
        function place(slot: mut<Slot>): mut<Token> { return slot.item; }
        function swap(slot: mut<Slot>, by: int32): void {
            let current: mut<Token> = place(slot);
            current = new Token(42);
            const value = 1 / by;
        }
        export function run(slot: mut<Slot>, by: int32): int32 {
            try { swap(slot, by); } catch (error) { return slot.item.n; }
            return 0;
        }
    `;
    exercise(compile({ "main.ts": source }, { names: ["run"] }), `
        for (const by of [0, 1]) {
            const before = {n:41};
            const slot = {item:before, other:9};
            assert.equal(api.run(slot, by), by === 0 ? 42 : 0);
            assert.deepEqual(slot, {item:{n:42}, other:9});
            assert.notEqual(slot.item, before);
        }
    `);
});

test("receiver and array payloads retain the update through failure and permit a later clear", () => {
    const source = `
        import { FixedArray } from "tsonic/collections";
        function edit(n:mut<int32>):mut<int32> { return n; }
        function inc(n:mut<int32>,d:int32):void { n+=1; const x = 1/d; }
        function clear(n:mut<int32|null>):void { n = null; }
        class Box {
            value:int32|null;
            constructor() { this.value=41; }
            apply(this:mut<Box>,d:int32):int32 {
                if (this.value === null) return -1;
                let grant:mut<int32> = edit(this.value);
                try { inc(grant,d); } catch (error) { return this.value ?? -2; }
                clear(this.value);
                return 0;
            }
        }
        export function receiver(b:mut<Box>, d:int32):int32 { return b.apply(d); }
        export function array(a:mut<FixedArray<int32|null,2>>,d:int32):int32 {
            if (a[0] === null) return -1;
            let grant:mut<int32> = edit(a[0]);
            try { inc(grant,d); } catch (error) { return a[0] ?? -2; }
            clear(a[0]);
            return 0;
        }
    `;
    exercise(compile({"main.ts":source}, {names:["receiver","array"]}), `
        const b={value:41}, a=[41,5];
        for (const [fn,value] of [[api.receiver,b],[api.array,a]]) {
            assert.equal(fn(value,0),42);
            assert.equal(fn(value,1),0);
            assert.equal(fn(value,0),-1);
        }
        assert.deepEqual(b,{value:null});
        assert.deepEqual(a,[null,5]);
    `);
});
