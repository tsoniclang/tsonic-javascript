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
}
