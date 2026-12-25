import assert from "node:assert/strict";
import test from "node:test";
import { lowerText, upperText } from "../src/runtime/letters.mjs";
import { examples } from "./support/run-text.mjs";
import { compile, exercise } from "./support/project.mjs";

const { expected, letterDigest } = await import(new URL("../test/evaluate/letter-digest.mjs", import.meta.resolve("@tsonic/host/build")));

test("every character becomes what the language says, also on a Node with another version of Unicode", () => {
    assert.equal(letterDigest(upperText, lowerText), expected);
});

test("a constant and a call give the same letters", async () => {
    const text = "Straße ŉ ǰ İ ΟΔΟΣ ΑΣ.Α ʕΣ \u{16ea0}Σ \u{16ebb}Σ\u{1acf}Σ \ua7d2\ua7d3\ua7f1Σ";
    const { source } = (await examples("text/letter-cases"))["constant-and-argument"];
    const built = compile({ "main.ts": source }, { names: ["run"] });
    exercise(built, `assert.equal(api.run(), ${JSON.stringify(upperText(text) + lowerText(text))});`);
});
