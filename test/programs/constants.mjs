import assert from "node:assert/strict";
import { test } from "node:test";

export function constantPrograms(library) {
    test("a private calculation can wait for an imported value and resume inside a call", async () => {
        const { run } = await library(`
            import { amount } from "./math.js";
            const total = comptime(add(2));
            function add(n: int32): int32 { return n + amount; }
            export function run(): int32 { return total + amount; }
        `, "export const amount: int32 = 4 * 5;");
        assert.equal(run(), 42);
    });

    test("materialized module values keep exact scalar bits, text and the selected arm", async () => {
        const { run } = await library(`
            const word = "yes";
            const flag: boolean = word === "yes" || flag;
            const n: uint64 = 18446744073709551615;
            const sign: float64 = -0.0;
            const choice: float64 | null = flag && n + 1 === 0 ? sign : null;
            export function run(): float64 { return choice ?? 42.0; }
        `);
        assert.ok(Object.is(run(), -0));
    });
}
