import { test } from "node:test";
import { compile, exercise } from "../../support/project.mjs";
import { foreign, lent } from "../../support/foreign.mjs";

test("a converted record can hold a class that carries a loan", () => {
    const output = foreign(`
        import { Cell, size } from "./foreign.js";
        import type { Options } from "./foreign.js";
        export function run(): int32 {
            let number: int32 = 6;
            let request: Options = { bytes: [7, 8], cell: new Cell(number) };
            const count = size(request);
            request.cell.n += count;
            return number;
        }
    `, ["run"], [{ declaration: "size(options: Options): int32", rules: { inputs: [lent] } }], {
        header: `export class Cell { n: mut<int32>; constructor(n: mut<int32>) { this.n = n; } }
            export type Options = { bytes: uint8[]; cell: Cell };\n`,
        native: "export const size = options => options.bytes instanceof Uint8Array && options.cell ? options.bytes.length : -1;",
    });
    exercise(output, "assert.equal(api.run(), 8);");
});

test("a record cannot have a loan field directly, nor can a union have a slice arm", () => {
    compile({ "main.ts": "type Bad = { bytes: uint8[]; cell: mut<int32> }; export function main(): void {}" }, { reject: /SIG08/ });
    compile({ "main.ts": "function f(x: Slice<uint8> | string): void {} export function main(): void {}" }, { reject: /SIG11/ });
});

test("a constructor calls a method on the completed receiver or keeps the receiver private", () => {
    const output = compile({ "main.ts": `
        class Seen {
            x: int32;
            constructor(log: mut<int32>) { this.x = 2; this.note(log); this.x = 5; }
            note(log: mut<int32>): void { log = this.x; }
        }
        class Plain {
            x: int32;
            constructor(n: int32) { const get = (): int32 => n; this.x = get(); }
        }
        export function run(): int32 {
            let log: int32 = 0;
            const seen = new Seen(log);
            const plain = new Plain(7);
            return log * 100 + seen.x * 10 + plain.x;
        }
    ` }, { names: ["run"] });
    exercise(output, "assert.equal(api.run(), 257);");
    compile({ "main.ts": `
        class Bad { x: int32; constructor() { this.x = 1; const k = (): int32 => this.x; } }
        export function main(): void {}
    ` }, { reject: /FIELD03/ });
});

test("a copy of a fixed array copies each mutable inner array", () => {
    const output = compile({ "main.ts": `
        export function run(): int32 {
            let a: int32[2][2] = [[1, 2], [3, 4]];
            let b = copy(a);
            b[0][0] = 8;
            return a[0][0] * 10 + b[0][0];
        }
    ` }, { names: ["run"] });
    exercise(output, "assert.equal(api.run(), 18);");
});

test("a branch that stops leaves no arguments pending and an ignored sequence still advances", () => {
    const output = compile({ "main.ts": `
        function stop(): never { throw new Error("stop"); }
        function two(a: int32, b: int32): int32 { return a + b; }
        function first(log: mut<int32>): int32 { log += 1; return log; }
        function* steps(log: owned<Shared<Atomic<int32>>>): Sequence<int32> {
            log.value.store(1); yield 4; log.value.store(2); yield 5; log.value.store(3);
        }
        export function run(ok: boolean): int32 {
            let count: int32 = 0;
            try { count = ok ? 7 : two(first(count), stop()); } catch (e) { count += 10; }
            return count;
        }
        export function all(): int32 {
            const log = new Shared<Atomic<int32>>(new Atomic<int32>(0));
            for (const ignored of steps(copy(log))) {}
            return log.value.load();
        }
    ` }, { names: ["run", "all"] });
    exercise(output, "assert.deepEqual([api.run(true), api.run(false), api.all()], [7, 11, 3]);");
});
