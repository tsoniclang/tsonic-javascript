import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, exercise, text } from "./support/project.mjs";
import { foreign, lent } from "./support/foreign.mjs";
import { traced } from "./support/trace.mjs";

// The elements of arrays, lists and maps at the edges: a release that fails, zeros in rows, and the named cases of
// docs/design/lld/02-values.md, section 13.

const tasks = `
    async function step(): Task<void> { }
    function end(id: int32, bad: boolean): void { note(id); if (bad) throw new Error(\`\${id}\`); }
    // It waits when it is released, and then its finalizer runs. That can fail.
    async function work(id: owned<int32>, bad: owned<boolean>): Task<void> { try { await step(); } finally { end(id, bad); } }
`;

test("each element is released if some releases fail, and the last error arrives", () => {
    traced(tasks + `
        function three(a: boolean, b: boolean, c: boolean): Task<void>[] { return [work(1, a), work(2, b), work(3, c)]; }
        export function scope(a: boolean, b: boolean, c: boolean): void { const list = three(a, b, c); note(9); }
        export function fixed(a: boolean, b: boolean): void { const row: Task<void>[2] = [work(1, a), work(2, b)]; note(9); }
        export function rows(a: boolean, b: boolean): void { const list: Task<void>[][] = [three(false, a, false), [work(4, b)]]; note(9); }
        export function cleared(a: boolean, b: boolean, c: boolean): uint32 {
            let list = three(a, b, c);
            try { list.clear(); } catch (error) { note(6); }
            const left = list.count;
            list.add(work(5, false));
            return left;
        }
        export function mapped(a: boolean, b: boolean): uint32 {
            let map = new Map<string, Task<void>>();
            map.set("a", work(1, a));
            map.set("b", work(2, b));
            try { map.clear(); } catch (error) { note(8); }
            return map.count;
        }
        export function removed(bad: boolean): uint32 { let list = three(false, bad, false); { const one = list.remove(1); note(7); } return list.count; }
    `, ["scope", "fixed", "rows", "cleared", "mapped", "removed"], `
        const fails = (call, message) => assert.throws(call, error => error.message === message);
        api.scope(false, false, false); events(9, 3, 2, 1);
        fails(() => api.scope(true, false, true), "1"); events(9, 3, 2, 1);
        fails(() => api.scope(false, true, true), "2"); events(9, 3, 2, 1);
        fails(() => api.fixed(true, true), "1"); events(9, 2, 1);
        fails(() => api.rows(true, true), "2"); events(9, 4, 3, 2, 1);
        fails(() => api.rows(false, true), "4"); events(9, 4, 3, 2, 1);
        assert.equal(api.cleared(true, true, false), 0); events(3, 2, 1, 6, 5);
        assert.equal(api.cleared(false, false, false), 0); events(3, 2, 1, 5);
        assert.equal(api.mapped(true, false), 0); assert.deepEqual(log.splice(0).sort(), [1, 2, 8]);
        assert.equal(api.removed(false), 2); events(7, 2, 3, 1);
        fails(() => api.removed(true), "2"); events(7, 2, 3, 1);
    `);
});

test("a part of a list literal copies its elements or moves them", () => {
    traced(`
        class Token { id: int32; constructor(id: int32) { this.id = id; } @drop close(this: mut<Token>): void { note(this.id); } }
        export function moved(): uint32 {
            const first = [new Token(1), new Token(2)];
            const fixed: Token[2] = [new Token(3), new Token(4)];
            const all: Token[] = [...move(first), new Token(5), ...move(fixed)];
            note(9);
            return all.count;
        }
        export function copied(): int32 {
            const rows = [{ n: 1 }, { n: 2 }];
            let all = [...rows.slice(1), ...rows];
            all[0].n = 7;
            return rows[1].n * 100 + all[0].n * 10 + all[2].n;
        }
        export function bytes(): string {
            const row: uint8[3] = [1, 2, 3];
            const more: uint8[] = [4, 5];
            const all = [...row.slice(1), ...more, 6, ...move(more), ...row];
            let text = "";
            for (const value of all) text += \`\${value}\`;
            return text;
        }
        export function inserted(at: uint32): uint32 { let list: Token[] = [new Token(1), new Token(2)]; list.insert(at, new Token(3)); note(9); return list.count; }
        export function replaced(text: string, other: string): string { return text.replaceAll("a", other) + text.replaceAll("a", "$&") + text.replaceAll("a", "-"); }
    `, ["moved", "copied", "bytes", "inserted", "replaced"], `
        assert.equal(api.moved(), 5); events(9, 4, 3, 5, 2, 1);
        assert.equal(api.copied(), 272);
        assert.equal(api.bytes(), "2345645123");
        assert.equal(api.inserted(1), 3); events(9, 2, 3, 1);
        assert.throws(() => api.inserted(3), error => error.constructor === Error && error.category === "Bounds"); events(3, 2, 1);
        assert.equal(api.replaced("banana", "$1"), "b$1n$1n$1" + "b$&n$&n$&" + "b-n-n-");
    `);
});

test("an element that pop gives is released once, after its use", () => {
    traced(`
        class Token { id: int32; constructor(id: int32) { this.id = id; } @drop close(this: mut<Token>): void { note(this.id); } }
        export function last(): int32 {
            let list: Token[] = [new Token(1), new Token(2)];
            const token = list.pop();
            if (token === null) return 0;
            note(8);
            const id = token.id;
            note(9);
            return id;
        }
        export function dropped(): void { let list: Token[] = [new Token(1), new Token(2)]; list.pop(); note(9); }
        export function none(): boolean { let list: Token[] = []; return list.pop() === null; }
    `, ["last", "dropped", "none"], `
        assert.equal(api.last(), 2); events(8, 9, 2, 1);
        api.dropped(); events(2, 9, 1);
        assert.equal(api.none(), true); events();
    `);
});

test("each row of an array with zeros is an array of its own", () => {
    const output = compile({ "main.ts": `
        export function ints(): string { let a = new int32[2][3](); a[0][1] = 5; return \`\${a[0][0]}\${a[0][1]}\${a[1][0]}\${a[1][1]}\${a[1][2]}\`; }
        export function bytes(): string { let a = new uint8[3][2](); a[2][1] = 255; a[2][1] += 1; a[1][0] = 7; return \`\${a[0][0]}\${a[1][0]}\${a[2][0]}\${a[2][1]}\`; }
        export function longs(): int64 { let a = new int64[2][2](); a[1][1] = 9007199254740993; return a[0][1] + a[1][1]; }
        export function deep(): string { let a = new float64[2][2][2](); a[1][0][1] = 0.5; a[0][0][1] = 2; return \`\${a[0][0][1]} \${a[0][1][1]} \${a[1][0][1]} \${a[1][1][1]}\`; }
        export function truths(): string { let a = new boolean[2][2](); a[0][0] = true; return \`\${a[0][0]} \${a[0][1]} \${a[1][0]}\`; }
        export function replaced(): string { let a = new int32[2][2](); a[0] = [1, 2]; a[1][0] = 3; return \`\${a[0][0]}\${a[0][1]}\${a[1][0]}\${a[1][1]}\`; }
        export function empty(): int32 { const a = new int32[2][0](); let n: int32 = 0; for (const row of a) { n += 1; for (const item of row) n += 10; } return n; }
    ` }, { names: ["ints", "bytes", "longs", "deep", "truths", "replaced", "empty"] });
    exercise(output, `
        assert.deepEqual([api.ints(), api.bytes(), api.longs(), api.deep(), api.truths(), api.replaced(), api.empty()],
            ["05000", "0700", 9007199254740993n, "2 0 0.5 0", "true false false", "1230", 2]);
    `);
});

test("a negative zero stays one in both widths, as a constant and through a call, and in a text", () => {
    const output = compile({ "main.ts": `
        const wide: float64 = -0;
        const narrow: float32 = -0;
        function same(value: float64): float64 { return value; }
        export function values(): float64[] { return [1 / wide, 1 / float64(narrow), 1 / same(wide), 1 / (0 * -1.5), 1 / -same(0)]; }
        export function texts(): string { return \`\${wide} \${narrow} \${-same(0)}\`; }
        export function equal(): boolean { return wide === 0 && narrow === 0; }
        export function elements(): float64 { const list: float64[] = [wide]; let row = new float64[2](); row[1] = list[0]; return 1 / row[1]; }
    ` }, { names: ["values", "texts", "equal", "elements"] });
    exercise(output, `
        assert.deepEqual(api.values(), [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity]);
        assert.deepEqual([api.texts(), api.equal(), api.elements()], ["-0 -0 -0", true, -Infinity]);
    `);
});

test("a list of bytes shows only what it contains, and a part of a part counts from its own start", () => {
    const output = foreign(`
        import { sum } from "./foreign.js";
        export function reserved(): float64 { let list: uint8[] = [1, 2, 3]; list.reserve(8); list.add(4); list.pop(); return sum(list); }
        export function part(from: uint32, to: uint32): float64 { const list: uint8[] = [1, 2, 4, 8, 16, 32]; return sum(list.slice(1, 5).slice(from, to)); }
        export function change(): string { let list: int32[] = [1, 2, 3, 4, 5]; { let part: mut<Slice<int32>> = list.slice(1); let inner: mut<Slice<int32>> = part.slice(1, 3); inner[0] = 9; } return \`\${list[1]}\${list[2]}\${list[3]}\`; }
    `, ["reserved", "part", "change"], [{ declaration: "sum(bytes: Slice<uint8>): float64", rules: { inputs: [lent] } }], { native: `
        export const seen = [];
        export function sum(bytes) { seen.push(bytes.constructor.name, bytes.length); return bytes.reduce((sum, value) => sum + value, 0); }
    ` });
    exercise(output, `
        import { seen } from "./foreign.mjs";
        assert.equal(api.reserved(), 6);
        assert.deepEqual(seen.splice(0), ["Uint8Array", 3]);
        assert.deepEqual([api.part(0, 4), api.part(1, 3), api.part(2, 2), api.change()], [30, 12, 0, "294"]);
        assert.throws(() => api.part(1, 5), error => error.category === "Bounds");
    `);
});

test("an entry that is missing is not one with an empty value", () => {
    const output = compile({ "main.ts": `
        export function found(key: string): string {
            let map = new Map<string, Unknown>();
            map.set("empty", Unknown.from(null));
            map.set("text", Unknown.from("a"));
            const value = map.get(key);
            if (value === null) return "missing";
            return value.isAbsent() ? "empty" : value.asString() ?? "other";
        }
    ` }, { names: ["found"] });
    exercise(output, 'assert.deepEqual(["empty", "text", "none"].map(api.found), ["empty", "a", "missing"]);');
    assert.doesNotMatch(text(output, output.manifest.entries[0].module), /undefined/);
});
