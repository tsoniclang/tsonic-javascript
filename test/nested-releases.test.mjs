import assert from "node:assert/strict";
import { test } from "node:test";
import { released } from "./support/releases.mjs";
import { runText } from "./support/run-text.mjs";

// Values inside of values, of which some fail when they are released, in a function that clears, removes, replaces or drops
// them. Every value is released once and in order, and the last error arrives. The seeds are fixed.
test("random nested values are released once and in order, also after an error", async () => {
    const wrong = [];
    let several = 0;
    for (let seed = 1; seed <= 80; seed += 1) {
        const program = released(seed), result = await runText(program.text);
        if (result.gives !== program.expected) wrong.push(`${seed}: ${JSON.stringify(result)}, expected ${program.expected}\n${program.text}`);
        if (program.several) several += 1;
    }
    assert.equal(wrong.length, 0, wrong.slice(0, 2).join("\n"));
    assert.ok(several > 50, `${several} programs with several errors`);
});
