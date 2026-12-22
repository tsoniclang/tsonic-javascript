import assert from "node:assert/strict";
import test from "node:test";
import { calls, check, reader } from "./support/checked.mjs";
import { compile, exercise } from "./support/project.mjs";
import { fixture } from "./support/recorder.mjs";

test("C01 nested constructors and a unary alias produce ordinary concrete fields", () => {
    const source = `
        class Box<T> {
            item: T;
            constructor(item: owned<T>) { this.item = move(item); }
        }
        class Pair<A, B> {
            second: B;
            constructor(second: owned<B>) { this.second = move(second); }
        }
        type Twice<F extends typefn<1>, T> = F<F<T>>;
        type WithText<T> = Pair<string, T>;
        export function boxed(value: Twice<Box, int32>): int32 { return value.item.item; }
        export function named(value: Twice<WithText, int32>): int32 { return value.second.second; }
    `;
    const output = compile({ "main.ts": source }, { names: ["boxed", "named"] });
    exercise(output, `
        assert.equal(api.boxed.length, 1);
        assert.equal(api.boxed({item:{item:42}}), 42);
        assert.equal(api.named.length, 1);
        assert.equal(api.named({second:{second:11}}), 11);
    `);
});

test("C04 empty storage, bounded indices and checked dynamic accesses have distinct behavior", () => {
    const source = `
        import { FixedArray, Fin } from "tsonic/collections";
        export function none(n: uint32): boolean {
            const empty = new FixedArray<Fin<0>, 0>();
            return Fin.from<0>(n) === null;
        }
        export function read(n: uint32): int32 | null {
            const data = new FixedArray<int32, 4>(1, 2, 3, 4);
            const slot = Fin.from<4>(n);
            if (slot === null) return null;
            return data[slot];
        }
        export function ordinary(n: uint32): int32 {
            const data = new FixedArray<int32, 4>(1, 2, 3, 4);
            return data[n];
        }
    `;
    const names = ["none", "read", "ordinary"];
    exercise(compile({ "main.ts": source }, { names }), `
        assert.equal(api.none(0), true);
        assert.equal(api.none(4294967295), true);
        assert.equal(api.read(0), 1);
        assert.equal(api.read(3), 4);
        assert.equal(api.read(4), null);
        assert.equal(api.ordinary(3), 4);
        assert.throws(() => api.ordinary(4), {category:"Bounds", operation:"Index"});
    `);
    compile({ "main.ts": source.replace("data[n]", "data[4]") }, { names, reject: /INDEX01/ });
});

test("C05 each sample demand shares code by width and reads again every time", () => {
    const microphone = fixture("fixtures.ts").split("export class Microphone")[1].split("export class Recorder")[0];
    const files = {
        "fixtures.ts": "export class Microphone" + microphone,
        "samples.ts": fixture("samples.ts"),
        "main.ts": `
            import { Microphone } from "./fixtures.js";
            import { readSamples } from "./samples.js";
            class Samples {
                first: float32; second: float32; third: float32;
                constructor(a: float32, b: float32, c: float32) {
                    this.first = a; this.second = b; this.third = c;
                }
            }
            export function blocks(m: mut<Microphone>): Samples {
                const a = readSamples<4>(m);
                const b = readSamples<4>(m);
                const c = readSamples<8>(m);
                return new Samples(a[0], b[0], c[0]);
            }
            export function large(m: mut<Microphone>): float32 {
                const a = readSamples<1024>(m);
                const b = readSamples<1024>(m);
                return b[0] - a[0];
            }
            function ordinary(n: int32): int32 { return n; }
            export function runtime(n: int32): int32 { return ordinary(4) + ordinary(n); }
            export function main(): void {}
        `,
    };
    const {program} = check(files);
    const selected = calls(program, "readSamples").map(call => call.entry);
    const sizes = selected.map(ref => reader.staticLow(program, ref));
    assert.deepEqual(sizes, [4, 4, 8, 1024, 1024]);
    assert.ok(reader.sameEntry(selected[0], selected[1]) && reader.sameEntry(selected[3], selected[4]));
    assert.ok(!reader.sameEntry(selected[0], selected[2]) && !reader.sameEntry(selected[3], selected[2]));
    const dynamic = calls(program, "ordinary");
    assert.equal(dynamic.length, 2);
    assert.ok(reader.sameEntry(dynamic[0].entry, dynamic[1].entry));
    const output = compile(files, { names: ["blocks", "large", "runtime"] });
    exercise(output, `
        const a = {count:0}, b = {count:0};
        assert.deepEqual(api.blocks(a), {first:1, second:5, third:9});
        assert.equal(a.count, 16);
        assert.equal(api.large(b), 1024);
        assert.equal(b.count, 2048);
        assert.equal(api.runtime(7), 11);
        assert.equal(api.runtime(-6), -2);
    `);
});

test("C06–08 required loops and recursion agree with live code at two downstream widths", () => {
    const files = {
        "library.ts": `
            import { FixedArray } from "tsonic/collections";
            export function recurse(n: int32): int32 {
                if (n === 0) return 0;
                return checked(n + recurse(n - 1));
            }
            export function sum(n: int32): int32 {
                let value: int32 = 0;
                for (let i: int32 = 1; i <= n; i += 1) value = checked(value + i);
                return value;
            }
            export function width<N extends comptime<uint32>>(): uint32 {
                let values = new FixedArray<uint32, N>();
                values[3] = N;
                return values[3];
            }
        `,
        "main.ts": `
            import { recurse, sum, width } from "./library.js";
            export function early(): int32 { return comptime(sum(6)) + comptime(recurse(6)); }
            export function live(n: int32): int32 { return sum(n) + recurse(n); }
            export function small(): uint32 { return width<4>(); }
            export function large(): uint32 { return width<8>(); }
        `,
    };
    const names = ["early", "live", "small", "large"];
    exercise(compile(files, { names }), `
        assert.equal(api.early(), 42);
        assert.equal(api.live(6), 42);
        assert.equal(api.live(4), 20);
        assert.equal(api.small(), 4);
        assert.equal(api.large(), 8);
    `);
    files["main.ts"] = files["main.ts"].replace("width<4>", "width<3>");
    compile(files, { names, reject: /library\.ts:\d+:\d+ INDEX01[\s\S]*related main\.ts:\d+:\d+/ });
});

test("ordinary calls and user operators only fault when reached, even when they return constants", () => {
    const source = `
        import { FixedArray } from "tsonic/collections";
        class Count {
            static [operators.add](x: Count, n: uint32): uint32 { return n; }
        }
        function four(): uint32 { return 4; }
        function bits(): uint32 { return 32; }
        export function shift(user: boolean): int32 {
            if (user) return 1 << (new Count() + uint32(32));
            let count: uint32 = 32;
            return 1 << count;
        }
        export function index(user: boolean): int32 {
            const a = new FixedArray<int32, 4>();
            if (user) return a[new Count() + uint32(4)];
            return a[four()];
        }
        export function skip(run: boolean): int32 {
            if (run) return 1 << bits();
            if (false) return 1 / 0;
            return 42;
        }
    `;
    exercise(compile({ "main.ts": source }, { names: ["shift", "index", "skip"] }), `
        for (const flag of [true, false]) {
            assert.throws(() => api.index(flag), {category:"Bounds", operation:"Index"});
            assert.throws(() => api.shift(flag), {category:"ShiftRange", operation:"ShiftLeft"});
        }
        assert.equal(api.skip(false), 42);
        assert.throws(() => api.skip(true), {category:"ShiftRange"});
    `);
});

test("downstream specializations evaluate a static expression separately for each width", () => {
    const files = {
        "library.ts": `
            export function offset<N extends comptime<uint32>>(): uint32 {
                return comptime(N + 1);
            }
        `,
        "main.ts": `
            import { offset } from "./library.js";
            export function first(): uint32 { return offset<4>(); }
            export function second(): uint32 { return offset<8>(); }
        `,
    };
    exercise(compile(files, { names: ["first", "second"] }), `
        assert.equal(api.first(), 5);
        assert.equal(api.second(), 9);
    `);
});
