import assert from "node:assert/strict";
import test from "node:test";
import * as api from "../dist/index.js";
import { compile, exercise, inert } from "./support/project.mjs";

const run = "export function run(): int32 { return 1; }";

test("R458: a library exports functions of its root", () => {
    const refuse = (files, name) => compile(files, { names: ["run", name], reject: /JS_ROOT Missing concrete function export/ });
    refuse({ "main.ts": run }, "absent");
    refuse({ "main.ts": run + "function local(): int32 { return 2; }" }, "local");
    refuse({ "main.ts": run + "export class Box { size(): int32 { return 2; } }" }, "size");
    refuse({ "main.ts": run + "export function same<T>(value: owned<T>): T { return move(value); }" }, "same");
    refuse({ "main.ts": run, "other.ts": "export function other(): int32 { return 2; }" }, "other");
});

test("R458: an application starts at its main and exports nothing else", () => {
    const { manifest } = compile({ "main.ts": run + "export function main(): void { run(); }" });
    assert.deepEqual(manifest.entries.map(entry => entry.name), ["main"]);
});

test("R459: an exported name selects one function, once", () => {
    const sizes = "export function size(value: int32): int32 { return value; } export function size(value: boolean): int32 { return 2; }";
    compile({ "main.ts": sizes }, { names: ["size"], reject: /JS_NAME Several concrete entries for export size/ });
    compile({ "main.ts": run }, { names: ["run", "run"], reject: /main\.ts@\d+ JS_NAME Several selected entries export run/ });
});

test("R459: a function can have several exported names", () => {
    const output = compile({ "main.ts": run + "export { run as again };" }, { names: ["run", "again"] });
    exercise(output, "assert.equal(api.run() + api.again(), 2);");
});

test("a position that is not an unsigned number of 32 bits is refused in the call that gets it", () => {
    const options = api.createOptions(false);
    api.linkFunction(options, "id", "function", "library", "named", "run");
    for (const wrong of [-1, 1.5, NaN, 2 ** 32, "0", null, undefined]) {
        assert.throws(() => api.selectName(options, wrong, "run"), RangeError);
        assert.throws(() => api.selectEntry(options, wrong), RangeError);
        assert.throws(() => api.linkValue(options, "union", wrong), RangeError);
    }
});

test("a link with an unknown word is refused in the call that gets it", () => {
    const options = api.createOptions(false);
    assert.throws(() => api.linkFunction(options, "id", "method", "library", "named", "run"), /Unknown form of a link: method/);
    assert.throws(() => api.linkFunction(options, "id", "function", "library", "star", "run"), /Unknown access of a link: star/);
    assert.throws(() => api.linkValue(options, "list", 1), /Unknown conversion: list/);
});

// Both dependencies define a Cell and a read. The binding, the initializer and the
// mutable receiver must all belong to the selected module.
function counter(factor) {
    return `
        class Cell {
            value: int32;
            constructor(n: int32) { this.value = n; }
            advance(this: mut<Cell>): void { this.value += ${factor}; }
        }
        export function read(n: int32): int32 {
            let cell = new Cell(n * ${factor});
            cell.advance();
            return cell.value;
        }
    `;
}

const label = 'a "quoted" line\nλ🌍\\end';
const root = `
    import { read as low } from "./low.js";
    import { read as high } from "./high.js";
    export function pair(n: int32): int32 { return high(n) * 100 + low(n); }
    export function text(): string { return ${JSON.stringify(label)}; }
    export { pair as other };
`;

for (const reverse of [false, true]) {
    for (const names of [["pair"], ["text", "other"], ["other", "pair", "text"]]) {
        test("publication with " + names.join(", ") + " and reverse=" + reverse, () => {
            const files = [["low.ts", counter(2)], ["high.ts", counter(7)]];
            const output = compile({
                "main.ts": root,
                ...Object.fromEntries(reverse ? files.reverse() : files),
            }, { names });
            assert.deepEqual(output.manifest.entries.map(e => e.name).sort(), [...names].sort());
            inert(output);
            exercise(output, `
                for (const name of ${JSON.stringify(names)}) {
                    if (name === "text") assert.equal(api.text(), ${JSON.stringify(label)});
                    else {
                        for (let n = -8; n <= 8; n++) assert.equal(api[name](n), 702 * (n + 1));
                    }
                }
            `);
        });
    }
}
