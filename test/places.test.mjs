import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compile, exercise, inert } from "./support/project.mjs";

const tick = readFileSync(new URL("../examples/tick.ts", import.meta.url), "utf8");

test("F02 passes the caller's field location to advance", () => {
    const output = compile({ "main.ts": tick }, { names: ["tick"] });
    assert.deepEqual(output.manifest.entries, [{
        module: output.modules[0], name: "tick", parameters: ["Direct"], result: "Direct",
    }]);
    assert.deepEqual(output.manifest.bindings, []);
    inert(output);
    exercise(output, `
        const pixel = {red: 41};
        assert.equal(api.tick(pixel), 42);
        assert.equal(pixel.red, 42);
    `);
});

test("evaluate a returned receiver once and arguments from left to right", () => {
    const output = compile({ "main.ts": tick + `
        function select(count: mut<Pixel>, target: mut<Pixel>): mut<Pixel, target> {
            count.red += 1;
            return target;
        }
        function next(count: mut<Pixel>): int32 {
            count.red += 1;
            return count.red;
        }
        function pair(left: int32, right: int32): int32 { return left * 10 + right; }
        export function run(counter: mut<Pixel>, pixel: mut<Pixel>): int32 {
            advance(select(counter, pixel).red);
            return pair(next(counter), next(counter));
        }
    ` }, { names: ["run"] });
    exercise(output, `
        const pixel = {red: 41}, counter = {red: 0};
        assert.equal(api.run(counter, pixel), 23);
        assert.equal(counter.red, 3);
        assert.equal(pixel.red, 42);
    `);
});

test("a write survives a later fault, with its sibling intact", () => {
    const output = compile({ "main.ts": `
        class Pair {
            red: int32; green: int32;
            constructor() { this.red = 0; this.green = 0; }
        }
        function fail(target: mut<int32>, by: int32): int32 {
            target += 1;
            return target / by;
        }
        export function run(p: mut<Pair>, n: int32): int32 { return fail(p.red, n); }
    ` }, { names: ["run"] });
    exercise(output, `
        const pair = {red: 41, green: -5};
        assert.throws(() => api.run(pair, 0), {category: "ZeroDivisor", operation: "Divide"});
        assert.deepEqual(pair, {red: 42, green: -5});
    `);
});
