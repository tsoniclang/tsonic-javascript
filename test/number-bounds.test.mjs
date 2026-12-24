import assert from "node:assert/strict";
import { test } from "node:test";
import { runText } from "./support/run-text.mjs";

// A function with a union of numeric types as the bound, and the same function with each type written into it, get the same numbers.
// `run` gives the calls that differ.
const { pairs, random, runs } = await import(new URL("../test/escapes/number-bounds.mjs", import.meta.resolve("@tsonic/host/build")));

// All pairs of numeric types: EVERY=1 COUNT=1000 node --test test/number-bounds.test.mjs
const every = Number(process.env.EVERY ?? 9), from = Number(process.env.FROM ?? 0), count = Number(process.env.COUNT ?? 60);

test("every operation gives what it gives with the type written out", async () => {
    let calls = 0;
    for (const [position, members] of pairs.entries()) {
        if (position % every !== from) continue;
        const { source, count } = runs(members);
        const result = await runText(source);
        assert.equal(result.gives, "", `${members.join(" | ")}: ${JSON.stringify(result).slice(0, 2000)}`);
        calls += count;
    }
    assert.ok(calls > 0);
});

test("so do random functions with loops, conditions, cases and calls", async () => {
    const wrong = [];
    for (let seed = 1; seed <= count; seed += 1) {
        const { name, source } = random(seed), result = await runText(source);
        if (result.gives !== "") wrong.push(`${name}: ${JSON.stringify(result).slice(0, 600)}`);
    }
    assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} of ${count}`);
});
