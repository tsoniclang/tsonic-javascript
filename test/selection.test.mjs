import test from "node:test";
import { compile, exercise, inert } from "./support/project.mjs";

test("copyable fields are independent while transfer preserves a reference object's identity", () => {
    const source = `
        class Point implements ImplicitlyCopyable {
            x: int32;
            constructor(x: int32) { this.x = x; }
        }
        @reference class Camera {}
        export function duplicate(): int32 {
            const original = new Point(1);
            let other = original;
            other.x = 2;
            return original.x * 10 + other.x;
        }
        export function transfer(camera: owned<Camera>): Camera { return move(camera); }
        export function scalar(n: owned<int32>): int32 { return move(n); }
    `;
    const output = compile({ "main.ts": source }, { names: ["duplicate", "transfer", "scalar"] });
    inert(output);
    exercise(output, `
        const camera = {};
        assert.equal(api.duplicate(), 12);
        assert.equal(api.transfer(camera), camera);
        assert.equal(api.scalar(17), 17);
    `);
});

test("absence is one arm, distinct from zero, false and empty text", () => {
    const source = `
        export function numberOr(v: int32 | null): int32 { return v ?? 17; }
        export function textOr(v: string | undefined): string { return v ?? "fallback"; }
        export function truthOr(v: boolean | null | undefined): boolean { return v ?? true; }
        export function fromNull(): boolean { return truthOr(null); }
        export function fromUndefined(): boolean { return truthOr(undefined); }
    `;
    exercise(compile({ "main.ts": source }, {
        names: ["numberOr", "textOr", "truthOr", "fromNull", "fromUndefined"],
    }), `
        assert.equal(api.numberOr(0), 0);
        assert.equal(api.numberOr(null), 17);
        assert.equal(api.textOr(""), "");
        assert.equal(api.textOr(null), "fallback");
        assert.equal(api.truthOr(false), false);
        assert.equal(api.fromNull(), true);
        assert.equal(api.fromUndefined(), true);
    `);
});

test("runtime union tags preserve equal JS numbers, exact arguments and wildcard matches", () => {
    const source = `
        class Pair<A, B> {}
        class Box<T> {}
        function classify(n: int32 | float64): boolean { return is<int32>(n); }
        export function integer(): boolean { return classify(int32(1)); }
        export function real(): boolean { return classify(float64(1)); }
        function project<T>(value: T | int32): int32 {
            if (is<T>(value)) return 0;
            return value;
        }
        export function disjoint(): int32 { return project<string>(42); }
        export function root(): int32 { return project<boolean | string>(true); }
        export function overlap(): int32 { return project<int32 | string>(42); }
        function pair(value: Pair<int32, string> | Pair<int32, boolean> | Pair<int64, boolean>): int32 {
            let result: int32 = 0;
            if (is<Pair<int32, string>>(value)) result += 10;
            if (is<Pair<int32, _>>(value)) result += 1;
            return result;
        }
        export function both(): int32 { return pair(new Pair<int32, string>()); }
        export function partial(): int32 { return pair(new Pair<int32, boolean>()); }
        export function neither(): int32 { return pair(new Pair<int64, boolean>()); }
        function box(value: Box<int32> | Box<int32 | string>): int32 {
            if (!is<Box<_>>(value)) return -1;
            if (is<Box<int32>>(value)) return 1;
            return 2;
        }
        export function simple(): int32 { return box(new Box<int32>()); }
        export function nested(): int32 { return box(new Box<int32 | string>()); }
        function increment(n: mut<int32>): int32 { n += 1; return n; }
        export function known(): int32 {
            let count: int32 = 0;
            if (is<int32>(increment(count))) return count;
            return -1;
        }
    `;
    const values = {
        integer: true, real: false, disjoint: 42, root: 0, overlap: 0, both: 11, partial: 1,
        neither: 0, simple: 1, nested: 2, known: 1,
    };
    const output = compile({ "main.ts": source }, { names: Object.keys(values) });
    exercise(output, `
        for (const [name, value] of Object.entries(${JSON.stringify(values)})) assert.equal(api[name](), value, name);
    `);
});

for (const reverse of [false, true]) {
    test("specificity, presence and generic selection with reversed declarations = " + reverse, () => {
        function family(first, second) {
            return reverse ? second + first : first + second;
        }
        const source =
            family('function choose(v: int16): int32 { return 16; }', 'function choose(v: int32): int32 { return 32; }') +
            family('function size(v: int32): int32 { return 1; }', 'function size(v: int32 | null): int32 { return 2; }') +
            family('function describe<T>(value: T): string { return "generic"; }',
                'function describe(value: int32): string { return "integer"; }') + `
            function display<T>(value: T): string { return describe(value); }
            export function explicit(): int32 { return choose(int16(1)); }
            export function byDefault(): int32 { return choose(1); }
            export function narrow(v: int32 | null): int32 {
                const first = size(v);
                if (v === null) return first;
                return first * 10 + size(v);
            }
            export function numeric(): string { return display<int32>(42); }
            export function text(): string { return display<string>("a"); }
        `;
        const names = ["explicit", "byDefault", "narrow", "numeric", "text"];
        exercise(compile({ "main.ts": source }, { names }), `
            assert.equal(api.explicit(), 16);
            assert.equal(api.byDefault(), 32);
            assert.equal(api.narrow(null), 2);
            assert.equal(api.narrow(6), 21);
            assert.equal(api.numeric(), "generic");
            assert.equal(api.text(), "generic");
        `);
        compile({ "main.ts": source + 'function tied(): string { return describe(int32(42)); }' },
            { names, reject: /main\.ts:\d+:\d+ CALL04/ });
    });
}

test("a right-owned product evaluates the original left then right exactly once", () => {
    const source = `
        class Row {
            x: int32; y: int32;
            constructor(x: int32, y: int32) { this.x = x; this.y = y; }
        }
        class Column {
            x: int32; y: int32;
            constructor(x: int32, y: int32) { this.x = x; this.y = y; }
            static [operators.multiply](row: Row, col: Column): int32 {
                return row.x * col.x + row.y * col.y;
            }
        }
        function row(log: mut<int32>): Row { log = log * 10 + 1; return new Row(1, 2); }
        function column(log: mut<int32>): Column { log = log * 10 + 2; return new Column(3, 4); }
        export function dot(): int32 {
            let log: int32 = 0;
            const value = row(log) * column(log);
            return value * 100 + log;
        }
    `;
    const output = compile({ "main.ts": source }, { names: ["dot"] });
    exercise(output, "assert.equal(api.dot(), 1112);");
});
