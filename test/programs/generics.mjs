import assert from "node:assert/strict";
import { test } from "node:test";

export function genericPrograms(library) {
    test("generic calls preserve nested targets, constants and recursive references", async () => {
        const { run } = await library(`
            function add<T>(n: int32): int32 { return n + 1; }
            function count<T>(n: int32): int32 {
                if (n === 0) return 10;
                return add<T>(count<T>(n - 1));
            }
            export function run(n: int32): int32 {
                return count<boolean>(n) + count<int32>(2) + count<boolean>(0);
            }
        `);
        assert.equal(run(0), 32);
        assert.equal(run(10), 42);
    });

    test("constructors and method calls keep the types of two applications of a class", async () => {
        const { run } = await library(`
            class Box<T extends ImplicitlyCopyable> {
                value: T;
                constructor(value: T) { this.value = value; }
                get(): T { return this.value; }
            }
            export function run(flag: boolean): int32 {
                const a = new Box<boolean>(flag);
                const b = new Box<int32>(42);
                return a.get() ? b.get() : 0;
            }
        `);
        assert.equal(run(true), 42);
        assert.equal(run(false), 0);
    });

    test("a constructor can call a reading method after it fills its last field", async () => {
        const { run } = await library(`
            class Item {
                value: int32;
                constructor() { this.value = 41; this.value = (this).read() + 1; }
                read(): int32 { return this.value; }
            }
            export function run(): int32 { return new Item().read(); }
        `);
        assert.equal(run(), 42);
    });

    test("a projected pattern tests a constant and calls its computed operand exactly once", async () => {
        const { run } = await library(`
            function next(n: mut<int32>): int32 { n += 1; return n; }
            function matches<T>(n: mut<int32>): boolean { return is<T>(next(n)); }
            function literal<T>(): boolean { return is<T>(1); }
            export function run(): int32 {
                let n: int32 = 0;
                if (!matches<int32>(n) || matches<boolean>(n)) return -1;
                if (literal<boolean>() || !literal<int32>()) return -2;
                return n;
            }
        `);
        assert.equal(run(), 2);
    });

    test("a union test retains equal arms and flattens a union argument", async () => {
        const { run } = await library(`
            function has<T, U>(x: T | U): boolean { return is<T>(x); }
            export function run(): int32 {
                if (!has<int32, int32>(12)) return 1;
                if (has<boolean, int32>(12)) return 2;
                if (!has<boolean | int32, string>(true)) return 3;
                if (has<boolean | int32, string>("other")) return 4;
                return 42;
            }
        `);
        assert.equal(run(), 42);
    });

    test("static arguments preserve signed values and boolean choices through forwarding", async () => {
        const { run } = await library(`
            function number<N extends comptime<int32>>(): int32 { return N; }
            function pick<B extends comptime<boolean>, N extends comptime<int32>>(): int32 {
                return B ? number<N>() : number<-7>();
            }
            export function run(flag: boolean): int32 {
                return flag ? pick<true, 42>() : pick<false, 42>();
            }
        `);
        assert.equal(run(true), 42);
        assert.equal(run(false), -7);
    });

    test("each static length checks the dynamic index of its own array", async () => {
        const { run } = await library(`
            import { FixedArray } from "tsonic/collections";
            function item<N extends comptime<uint32>>(a: FixedArray<int32, N>, i: uint32): int32 {
                return a[0] + a[i];
            }
            export function run(small: boolean, i: uint32): int32 {
                if (small) return item<1>(new FixedArray<int32, 1>(10), i);
                return item<2>(new FixedArray<int32, 2>(12, 30), i);
            }
        `);
        assert.equal(run(true, 0), 20);
        assert.equal(run(false, 1), 42);
        assert.throws(() => run(true, 1));
        assert.throws(() => run(false, 2));
    });

    test("a local extent fixes a calculated index and a shift while a runtime divisor can still fail", async () => {
        const { run } = await library(`
            import { FixedArray } from "tsonic/collections";
            function scale<N extends comptime<uint32>>(a: FixedArray<int32, N>, by: int32): int32 {
                let value = a[N - 1];
                value <<= N - 1;
                return value / by;
            }
            export function run(by: int32): int32 {
                const n = uint32(2);
                const a: FixedArray<int32, n> = new FixedArray<int32, n>(5, 21);
                return scale<n>(a, by);
            }
        `);
        assert.equal(run(1), 42);
        assert.equal(run(2), 21);
        assert.throws(() => run(0));
    });

    test("typed siblings guide literals and a fixed array supplies its element and extent", async () => {
        const { run } = await library(`
            import { FixedArray } from "tsonic/collections";
            function narrow<T extends ImplicitlyCopyable>(a: T, b: T): boolean {
                return is<uint8>(a) && is<uint8>(b);
            }
            function last<T extends ImplicitlyCopyable, N extends comptime<uint32>>(a: FixedArray<T, N>): T {
                return a[N - 1];
            }
            export function run(value: uint8): int32 {
                if (!narrow(255, value) || !narrow(value, 255)) return -1;
                return last(new FixedArray<int32, 2>(9, 42));
            }
        `);
        assert.equal(run(0), 42);
        assert.equal(run(255), 42);
    });

    test("an overload evaluates each argument once in source order and keeps the literal domain", async () => {
        const { run } = await library(`
            function next(n: mut<int32>): int32 { n += 1; return n; }
            function pick(x: int32, y: int32, n: int16): int32 { return 0; }
            function pick(x: int32, y: int32, n: int32): int32 { return x * 10 + y + n; }
            export function run(): int32 {
                let count = 0;
                const result = pick(next(count), next(count), 28);
                return result + count;
            }
        `);
        assert.equal(run(), 42);
    });

    test("closing the types in a generic body keeps its original overload", async () => {
        const { run } = await library(`
            function describe<T>(value: T): string { return "generic"; }
            function describe(value: int32): string { return "integer"; }
            function display<T>(value: T): string { return describe(value); }
            export function run(): string { return display<int32>(42); }
        `);
        assert.equal(run(), "generic");
    });

    test("a checked initializer supplies an array extent and the same runtime value", async () => {
        const { run } = await library(`
            import { FixedArray } from "tsonic/collections";
            type Row = FixedArray<int32, size>;
            const size: uint32 = width(1);
            function width(n: uint32): uint32 { return n * 2; }
            export function run(): int32 {
                const row: Row = new FixedArray<int32, size>(7, 42);
                return row[size - 1];
            }
        `);
        assert.equal(run(), 42);
    });

    test("applying a type constructor to two fields preserves each optional payload", async () => {
        const { run } = await library(`
            type Whole<T> = T;
            type Partly<T> = T | null;
            class Server<F extends typefn<1>> {
                readonly port: origins<F<int32>, port>;
                readonly secure: origins<F<boolean>, secure>;
                constructor(port: owned<F<int32>>, secure: owned<F<boolean>>) {
                    this.port = move(port);
                    this.secure = move(secure);
                }
            }
            function complete(given: Server<Partly>): Server<Whole> {
                return new Server<Whole>(given.port ?? 80, given.secure ?? true);
            }
            export function run(): int32 {
                const first = complete(new Server<Partly>(null, false));
                const second = complete(new Server<Partly>(443, null));
                return !first.secure && second.secure ? first.port + second.port : 0;
            }
        `);
        assert.equal(run(), 523);
    });

    test("a bound call inside try uses the selected method and its failure edge", async () => {
        const { run } = await library(`
            interface Reader { read(): int32; }
            class Good implements Reader { read(): int32 { return 40; } }
            class Bad implements Reader { read(): int32 { return 1 / 0; } }
            function read<T extends Reader>(item: T): int32 {
                try { return item.read(); } catch (e) { return 2; }
            }
            export function run(): int32 { return read<Good>(new Good()) + read<Bad>(new Bad()); }
        `);
        assert.equal(run(), 42);
    });

    test("a method bound chooses the matching interface in either order", async () => {
        const { run } = await library(`
            interface Mark<T> {}
            class Sample implements Mark<int32> {}
            interface Mapper<T> { apply<U extends Mark<T>>(value: U): int32; }
            class Both implements Mapper<int32>, Mapper<string> {
                apply<U>(value: U): int32 { return 21; }
            }
            function first<X extends Mapper<int32> & Mapper<string>>(item: X): int32 {
                return item.apply(new Sample());
            }
            function second<X extends Mapper<string> & Mapper<int32>>(item: X): int32 {
                return item.apply(new Sample());
            }
            export function run(): int32 { return first(new Both()) + second(new Both()); }
        `);
        assert.equal(run(), 42);
    });
}
