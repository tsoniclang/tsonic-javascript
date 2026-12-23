import assert from "node:assert/strict";
import { test } from "node:test";
import { formsOf } from "./support/forms/programs.mjs";
import { runText } from "./support/run-text.mjs";

// Random functions with loops, errors, tasks, sequences and closures, used with four types each: generic, and written out
// for each type, both with and without a test in each function that could throw. All four forms give the same result, and
// every value is released once. The seeds are fixed.
test("a generic function and the same function written out for each type do the same", async () => {
    const wrong = [];
    for (let seed = 1; seed <= 37; seed += 1) {
        // The language refuses this one: a cleanup of the sequence suspends (CLOSE01).
        if (seed === 7) continue;
        const forms = formsOf(seed), results = [];
        for (const [form, text] of Object.entries(forms)) results.push({ form, text, result: await runText(text) });
        const first = results[0].result.gives;
        for (const { form, text, result } of results) {
            if (typeof first === "string" && first.endsWith(" live 0") && result.gives === first) continue;
            wrong.push(`${seed}, ${form}: ${JSON.stringify(result)}, the first form gives ${JSON.stringify(first)}\n${text}`);
        }
    }
    assert.equal(wrong.length, 0, `${wrong.length} differ\n${wrong[0]}`);
});
