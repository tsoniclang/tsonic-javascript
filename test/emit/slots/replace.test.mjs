import { examples } from "../../support/run-text.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, text } from "../../support/project.mjs";

const project = compile({ "main.ts": (await examples("ownership/places/exchange-through-places"))["replace-and-exchange-place-values"].source }, { names: ["run"] });
const output = project.modules.map(file => text(project, file)).join("\n");

// The lines of a function of the output.
function body(name) {
    const start = output.indexOf("function " + name + "(");
    assert.notEqual(start, -1, name);
    return output.slice(output.indexOf("\n", start) + 1, output.indexOf("\n}", start)).split("\n").map(line => line.trim());
}

test("replace writes the place itself, without a pair for its loan", () => {
    assert.deepEqual(body("take"), ["const $2 = $1.count;", "$1.count = 0;", "return $2;"]);
    assert.deepEqual(body("local"), ["let x = n;", "const $1 = x;", "x = 2;", "const old = $1;", "return old + x | 0;"]);
    assert.deepEqual(body("outside"), ["const $1 = x[0];", "x[0] = 0;", "return $1;"]);
    assert.deepEqual(body("lent"), ["const $1 = x[0];", "x[0] = constructor_1(n);", "return $1.n;"]);
    assert.deepEqual(body("element").slice(-3), ["const $2 = xs[$1];", "xs[$1] = 3;", "return $2;"]);
    assert.deepEqual(body("expression").slice(1, 4), ["const $1 = Math.imul(x, 100);", "const $2 = x;", "x = 2;"]);
});

test("a result that nobody uses is not read", () => {
    assert.deepEqual(body("unused").slice(-1), ["xs[$1] = 3;"]);
    assert.equal(body("unused").filter(line => line.includes("xs[$1]")).length, 1);
    assert.deepEqual(body("unusedField"), ["x.n = n + 1 | 0;"]);
});
