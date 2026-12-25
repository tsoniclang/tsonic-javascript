import assert from "node:assert/strict";
import test from "node:test";
import { examples } from "../../support/run-text.mjs";
import { compile, exercise } from "../../support/project.mjs";

const digest = new URL("../test/evaluate/letter-digest.mjs", import.meta.resolve("@tsonic/host/build"));

test("the emitted string methods give Unicode 17.0 on every character", () => {
    assert.equal(process.versions.unicode, "17.0");
    const source = `
        export function upperOf(text: string): string { return text.upper(); }
        export function lowerOf(text: string): string { return text.lower(); }
    `;
    const built = compile({ "main.ts": source }, { names: ["upperOf", "lowerOf"] });
    exercise(built, `import { expected, letterDigest } from ${JSON.stringify(digest.href)};
        assert.equal(letterDigest(api.upperOf, api.lowerOf), expected);`);
});

test("a constant and a call give the same letters", async () => {
    const text = "Straße ŉ ǰ İ ΟΔΟΣ ΑΣ.Α ʕΣ \u{16ea0}Σ \u{16ebb}Σ\u{1acf}Σ \ua7d2\ua7d3\ua7f1Σ";
    const { source } = (await examples("text/letter-cases"))["constant-and-argument"];
    const built = compile({ "main.ts": source }, { names: ["run"] });
    exercise(built, `assert.equal(api.run(), ${JSON.stringify(text.toUpperCase() + text.toLowerCase())});`);
});
