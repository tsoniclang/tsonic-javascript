import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, exercise, text } from "./support/project.mjs";

const program = `
    class Item { value: int32; constructor(value: int32) { this.value = value; } }
    function sum(data: Slice<int32>): int32 { let total: int32 = 0; for (const item of data) total += item; return total; }
    function fill(data: mut<Slice<int32>>, value: int32): void { for (let i: uint32 = 0; i < data.count; i += 1) data[i] = value; }
    function rest(data: Slice<int32>): borrow<Slice<int32>, data> { return data.slice(1); }
    function raise(value: mut<int32>): void { value += 1; }
    function total(data: Slice<uint8>): int32 { let result: int32 = 0; for (const item of data) result += int32(item); return result; }
    function put(data: mut<Slice<uint8>>): void { data[0] = 9; }
    function change(data: mut<Slice<Item>>): void { data[0].value += 1; data[data.count - 1] = new Item(7); }
    export function whole(): int32 { const row: int32[3] = [1, 2, 3]; let list: int32[] = [4, 5]; list.add(6); return sum(row) * 10000 + sum(list) * 100 + sum([7, 8]); }
    export function parts(from: uint32, to: uint32): int32 { const list: int32[] = [1, 2, 4, 8]; return sum(list.slice(from, to)); }
    export function open(from: uint32): int32 { const row: int32[4] = [1, 2, 4, 8]; return sum(row.slice(from)); }
    export function inner(): int32 { const list: int32[] = [1, 2, 4, 8, 16]; return sum(rest(rest(list.slice(0, 4)))) * 100 + sum(list.slice(1).slice(1, 3)); }
    export function filled(): string { let row: int32[4] = [1, 2, 3, 4]; fill(row.slice(1, 3), 7); let list: int32[] = [1, 2]; fill(list, 5); return \`\${row[0]}\${row[1]}\${row[2]}\${row[3]}\${list[0]}\${list[1]}\`; }
    export function lent(): int32 { let list: int32[] = [1, 2, 3]; let part: mut<Slice<int32>> = list.slice(1); raise(part[1]); part[0] += 10; return list[1] * 10 + list[2]; }
    export function bytes(): int32 { let list: uint8[] = [1, 2, 3]; list.add(4); put(list.slice(2)); let row: uint8[3] = [1, 2, 3]; put(row); return total(list) * 100 + total(row.slice(0, 2)); }
    export function items(): int32 { let list: Item[] = []; list.add(new Item(1)); list.add(new Item(2)); list.add(new Item(3)); change(list.slice(0, 2)); return list[0].value * 100 + list[1].value * 10 + list[2].value; }
    export function joined(): string { const list: string[] = ["a", "b", "c"]; return list.slice(1).join("-") + list.slice(0, 0).join("-") + list.join(""); }
    export function decoded(from: uint32, to: uint32): string { const data = "aé😀".toBytes(); return string.fromBytes(data.slice(from, to)) ?? "broken"; }
`;

test("a slice is a view on an array or a list, and a part of a slice too", () => {
    const names = ["whole", "parts", "open", "inner", "filled", "lent", "bytes", "items", "joined", "decoded"], output = compile({ "main.ts": program }, { names });
    exercise(output, `
        assert.equal(api.whole(), 61515); assert.equal(api.parts(1, 3), 6); assert.equal(api.parts(4, 4), 0); assert.equal(api.parts(0, 4), 15);
        assert.equal(api.open(0), 15); assert.equal(api.open(4), 0); assert.equal(api.inner(), 1212); assert.equal(api.filled(), "177455");
        assert.equal(api.lent(), 124); assert.equal(api.bytes(), 1611); assert.equal(api.items(), 273); assert.equal(api.joined(), "b-cabc");
        assert.equal(api.decoded(0, 7), "aé😀"); assert.equal(api.decoded(1, 3), "é"); assert.equal(api.decoded(2, 7), "broken");
        for (const call of [() => api.parts(1, 5), () => api.parts(5, 5), () => api.open(5)]) assert.throws(call, error => error.category === "Bounds");
        assert.throws(() => api.parts(3, 1), error => error.category === "Order");
    `);
    // No element is copied for a part.
    assert.doesNotMatch(text(output, output.manifest.entries[0].module), /\.slice\(|subarray|\.\.\./);
});

const splits = `
    class Item { value: int32; constructor(value: int32) { this.value = value; } }
    class Bag { list: int32[]; calls: int32; constructor() { this.list = [1, 2, 3, 4]; this.calls = 0; } items(this: mut<Bag>): mut<int32[], this> { this.calls += 1; return this.list; } }
    function sum(data: Slice<int32>): int32 { let total: int32 = 0; for (const item of data) total = total * 10 + item; return total; }
    function step(value: mut<int32>): uint32 { value += 1; return 1; }
    function turn(list: mut<int32[]>, at: uint32): void { let [low, high]: mut<Slice<int32>> = list.split(at); low[0] = high[0]; high[0] = 9; }
    function replaced(list: mut<int32[]>): int32 { list = [5, 6, 7]; turn(list, 1); return sum(list); }
    export function array(at: uint32): int32 { const row: int32[4] = [1, 2, 3, 4]; const [low, high] = row.split(at); return sum(low) * 100000 + sum(high); }
    export function list(): int32 { let row: int32[] = [1, 2, 3]; turn(row, 2); return sum(row) * 1000 + replaced(row); }
    export function inner(): int32 { let row: int32[] = [1, 2, 3, 4, 5]; let [low, high]: mut<Slice<int32>> = row.slice(1).split(2); let [mid, end]: mut<Slice<int32>> = high.split(1); end[0] = mid[0]; mid[0] = low[1]; low[1] = end[0]; return sum(row); }
    export function bytes(): int32 { let row: uint8[] = [1, 2, 3]; row.add(4); let [low, high]: mut<Slice<uint8>> = row.split(3); high[0] = low[2]; low[2] = 200; const count = int32(high.count); return int32(row[2]) * 10 + int32(row[3]) + count; }
    export function items(): int32 { let row: Item[] = [new Item(1), new Item(2)]; let [low, high]: mut<Slice<Item>> = row.split(1); low[0].value = 5; high[0] = new Item(low[0].value + 1); return row[0].value * 10 + row[1].value; }
    export function once(): int32 { let bag = new Bag(); let [low, high]: mut<Slice<int32>> = bag.items().split(2); low[0] = high[1]; return bag.calls * 10000 + sum(bag.list); }
    export function halves(): int32 { let row: int32[] = [1, 2, 3]; const [, high] = row.split(step(row[0])); const [low] = row.split(2); return sum(high) * 100 + sum(low); }
    export function known(): int32 { const row: int32[3] = [1, 2, 3]; const [low, high] = row.split(1); return sum(low) + sum(high); }
`;

test("a split makes two slices of one storage", () => {
    const names = ["array", "list", "inner", "bytes", "items", "once", "halves", "known"], output = compile({ "main.ts": splits }, { names });
    exercise(output, `
        assert.equal(api.array(0), 1234); assert.equal(api.array(1), 100234); assert.equal(api.array(4), 123400000);
        assert.throws(() => api.array(5), error => error.category === "Bounds");
        assert.equal(api.list(), 329697); assert.equal(api.inner(), 12434); assert.equal(api.bytes(), 2004);
        assert.equal(api.items(), 56); assert.equal(api.once(), 14234); assert.equal(api.halves(), 2322); assert.equal(api.known(), 24);
    `);
    const written = text(output, output.manifest.entries[0].module);
    assert.doesNotMatch(written, /\.slice\(|subarray|\.\.\./);
    // A position that is inside for certain has no check, and a half without a name is not made.
    const known = /function known\([^]*?\n}/.exec(written)[0], halves = /function halves\([^]*?\n}/.exec(written)[0];
    assert.doesNotMatch(known, /checkPart/);
    assert.equal(halves.match(/data:/g).length, 2);
});
