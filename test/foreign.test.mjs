import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { foreign, lent, moduleOf, quiet } from "./support/foreign.mjs";
import { compile, execute, exercise, inert, sandbox, text, write } from "./support/project.mjs";

test("signed minimum is guarded before C abs and the acknowledged call has no runtime closure", () => {
    const functions = [{ declaration: "abs(x: int32): int32", rules: { inputs: [{ escapes: "no", requires: "minimum" }] } }];
    const program = `
        import { abs } from "./foreign.js";
        export function magnitude(x: int32): int32 | null {
            if (x === -2147483648) return null;
            return unsafe(() => abs(x));
        }
    `;
    const prepare = cwd => {
        const headers = join(dirname(process.execPath), "../include/node");
        const file = fileURLToPath(new URL("./support/magnitude.c", import.meta.url));
        execFileSync("cc", ["-std=c11", "-Wall", "-Werror", "-fPIC", "-shared", "-I", headers, file, "-o", "magnitude.node"], { cwd });
    };
    const native = `
        import { createRequire } from "node:module";
        const native = createRequire(import.meta.url)("./magnitude.node");
        export let calls = 0;
        export function abs(x) { calls++; return native.magnitude(x); }
    `;
    const output = foreign(program, ["magnitude"], functions, { native, prepare });
    inert(output);
    assert.doesNotMatch(text(output, output.manifest.entries[0].module), /unsafe|=>|function\s*\(/);
    exercise(output, `
        import { calls } from "./foreign.mjs";
        assert.equal(api.magnitude(-2147483648), null);
        assert.equal(calls, 0);
        assert.equal(api.magnitude(-42), 42);
        assert.equal(calls, 1);
        assert.equal(api.magnitude(2147483647), 2147483647);
        assert.equal(calls, 2);
    `);
});

const functions = [
    { declaration: "write(x: mut<int32>, fail: boolean): void", rules: { fails: true, inputs: [{ ...lent, writes: ["replace", "replace"] }, lent] } },
    { declaration: "address(x: mut<int32>): mut<int32>", rules: { inputs: [{ escapes: "result", writes: ["contents", "none"] }] } },
    { declaration: "call(cb: () => int32): int32", rules: { fails: true, reenters: true, inputs: [{ ...lent, calls: ["during", "repeated"], accepts: "passes" }] } },
    { declaration: "register(cb: owned<() => int32>): void", rules: { inputs: [{ ...lent, keeps: true, calls: ["later", "repeated"], accepts: "native" }] } },
];
const program = `
    import { write, address, call, register } from "./foreign.js";
    class Pair {
        a: int32; b: int32;
        constructor() { this.a = 0; this.b = 0; }
    }
    function add(x: mut<int32>): void { x += 1; }
    export function amend(box: mut<Pair>, fail: boolean): void { write(box.a, fail); }
    export function locate(box: mut<Pair>): void { add(address(box.b)); }
    export function now(x: int32): int32 { return call(() => x); }
    export function later(x: owned<int32>): void { register(move(() => x)); }
`;
const names = ["amend", "locate", "now", "later"];
const native = `
    export const error = new Error("native failure");
    export let saved;
    export function write(base, key, fail) { base[key] += 1; if (fail) throw error; }
    export function address(base, key, out) { out[0] = key; return base; }
    export function call(cb) { return cb(); }
    export function register(cb) { saved = cb; }
`;

test("a native file gets the actual location, keeps an owned function, and its error is not changed", () => {
    const output = foreign(program, names, functions, { native });
    assert.deepEqual(output.manifest.bindings, names.map((_, i) => ["write", "address", "call", "register"][i])
        .map(name => ({ id: "project/foreign.ts#" + name, name, specifier: "../foreign.mjs" })));
    exercise(output, `
        import { saved, error } from "./foreign.mjs";
        const pair = { a: 40, b: 4 };
        api.amend(pair, false); assert.deepEqual(pair, { a: 41, b: 4 });
        assert.throws(() => api.amend(pair, true), e => e === error);
        assert.deepEqual(pair, { a: 42, b: 4 });
        api.locate(pair); assert.deepEqual(pair, { a: 42, b: 5 });
        assert.equal(api.now(7), 7);
        assert.equal(saved, undefined);
        api.later(42);
        assert.equal(saved(), 42);
        saved.release?.();
    `);
});

test("a missing native file or export is refused at the declaration", () => {
    const lines = text => text.trim().split("\n").map(line => line.replace(/@\d+/, "@"));
    const none = foreign(program, names, functions, { reject: /JS_PROVIDER/ });
    assert.deepEqual(lines(none.stderr), ["write", "address", "call", "register"].map(name => "foreign.ts@ JS_PROVIDER There is no native file foreign.mjs for " + name + "."));
    const some = foreign(program, names, functions, { native: native.replace("function address", "function adress"), reject: /JS_PROVIDER/ });
    assert.deepEqual(lines(some.stderr), ["foreign.ts@ JS_PROVIDER The native file foreign.mjs does not export address."]);
    // A function that nothing calls needs none.
    foreign('import { a } from "./foreign.js"; export function run(): int32 { return a(); }', ["run"], ["a", "b"].map(name => ({ declaration: name + "(): int32" })), { native: "export const a = () => 1;" });
});

test("every form of an export is found without running the file", () => {
    const list = ["a", "b", "c", "d", "e", "f", "g"], used = list.map(name => name + "()").join(" + ");
    const functions = list.map(name => ({ declaration: name + "(): int32" }));
    const output = foreign(`import { ${list.join(", ")} } from "./foreign.js"; export function sum(): int32 { return ${used}; }`, ["sum"], functions, {
        native: `export const a = () => 1, { b, inner: [c] } = { b: () => 2, inner: [() => 3] };
            const local = () => 4; export { local as d }; export { e } from "./more.mjs"; export async function other() {} export class f { }
            export * from "./more.mjs"; console.log("loaded");`.replace("export class f { }", ""),
        prepare: cwd => write(cwd, "more.mjs", "export const e = () => 5, f = () => 6, g = () => 7;"),
    });
    assert.equal(execute(output.cwd, `const { sum } = await import("./out/${output.manifest.entries[0].module}"); console.log(sum());`).stdout, "loaded\n28\n");
});

test("overloads share one export, and their rules have the types of the inputs", () => {
    const text = "export declare function size(value: string): int32;\nexport declare function size(value: int32): int32;\n", inputs = [lent];
    const make = rules => ({ "main.ts": 'import { size } from "./native"; export function both(): int32 { return size("abc") + size(4); }', "native.ts": text,
        "native.rules.json": JSON.stringify(rules), "native.mjs": "export const size = value => value.length ?? value;" });
    const rules = { "size(string)": { ...quiet, inputs }, "size(int32)": { ...quiet, inputs } };
    exercise(compile(make(rules), { names: ["both"] }), "assert.equal(api.both(), 7);");
    compile(make({ size: { ...quiet, inputs } }), { names: ["both"], reject: /^IN10 .*native\.ts/ });
});

test("rules that do not fit their file are refused", () => {
    const make = (rules, reject) => compile({ "main.ts": 'import { run } from "./native"; export function main(): void { run(1); }',
        "native.ts": "export declare function run(value: int32): void;\n", "native.rules.json": typeof rules === "string" ? rules : JSON.stringify(rules), "native.mjs": "export function run() {}" }, { reject });
    const run = { ...quiet, inputs: [lent] };
    make({ run, other: quiet }, /^IN10 .*native\.ts/);
    make({}, /^native\.ts:1:\d+ EXTERNAL01 /);
    make({ run: { ...run, thread: undefined } }, /^native\.ts:1:\d+ EXTERNAL02 /);
    make({ run: { ...run, inputs: [lent, lent] } }, /EXTERNAL02|IN10/);
    make("[]", /Expected an object in native\.rules\.json/);
    make("{", /JSON/);
    for (const [change, field] of [[{ fails: "yes" }, "fails"], [{ thread: "main" }, "thread"], [{ thread: { input: -1 } }, "thread"], [{ requires: { text: 1 } }, "requires"], [{ inputs: {} }, "inputs"]]) {
        make({ run: { ...run, ...change } }, new RegExp("^Wrong value of " + field + " of run in native\\.rules\\.json"));
    }
    for (const input of [{ writes: ["none"] }, { calls: ["now"] }, { calls: ["during", "during"] }, { values: [null] }, { keeps: 1 }, { accepts: "yes" }, { escapes: false }]) {
        make({ run: { ...run, inputs: [input] } }, new RegExp("^Wrong value of " + Object.keys(input)[0] + " of input 0 of run in native"));
    }
    make({ run: { ...run, start: 0 } }, /^Unknown field start of run in native/);
    make({ run: { ...run, inputs: [{ ...lent, retained: true }] } }, /^Unknown field retained of input 0 of run in native/);
});

test("a class of a native file is made there, and its members are called on its object", () => {
    const rules = { fails: true, reenters: false, thread: "any", requires: "nothing" }, input = {};
    const output = compile({ "main.ts": `import { Box, open, Point, far } from "./native";
            export function handle(): int32 { const box = new Box(3); const other = Box.of(4); box.grow(2); const same = box; return box.size() * 10 + other.size() + (same === box ? 100 : 0); }
            export function names(): string { const box = open("a"); if (box === null) return "none"; let list = box.names(["x", "y"]); list.add("z"); return list.join("+"); }
            export function point(): float64 { let point = new Point(1, 2); const copy = point; point.x = 5; return far(copy) * 100 + far(point) + point.sum(); }
            export function fails(): void { new Box(-1); }`,
        "native.ts": `export declare class Box implements ImplicitlyCopyable {
                constructor(size: int32); static of(size: int32): Box; size(): int32; grow(by: int32): void; names(more: Slice<string>): string[];
            }
            export declare class Point implements ImplicitlyCopyable { x: float64; readonly y: float64; constructor(x: float64, y: float64); sum(): float64; }
            export declare function open(path: string): Box | null; export declare function far(point: Point): float64;`,
        "native.rules.json": JSON.stringify({ Box: { category: "handle", identity: true, contains: [["nothing"]] }, "Box.constructor": { ...rules, inputs: [input] }, "Box.of": { ...rules, inputs: [input] },
            "Box.size": { ...rules, receiver: input }, "Box.grow": { ...rules, receiver: input, inputs: [input] }, "Box.names": { ...rules, receiver: input, inputs: [lent] },
            Point: { category: "value" }, "Point.constructor": { ...rules, inputs: [input, input] }, "Point.sum": { ...rules, receiver: input }, open: { ...rules, inputs: [input] }, far: { ...rules, inputs: [input] } }),
        "native.mjs": `export const error = new RangeError("too small");
            export class Box { static of(size) { return new Box(size); } #size; constructor(size) { if (size < 0) throw error; this.#size = size; } size() { return this.#size; } grow(by) { this.#size += by; }
                names({ data, start, count }) { return data.slice(start, start + count).reverse(); } }
            export class Point { constructor(x, y) { this.x = x; this.y = y; } sum() { return this.x + this.y; } }
            export const open = path => path === "" ? null : new Box(1), far = ({ x, y }) => x * y;`,
    }, { names: ["handle", "names", "point", "fails"] });
    exercise(output, `import { error } from "./native.mjs"; assert.equal(api.handle(), 154); assert.equal(api.names(), "y+x+z"); assert.equal(api.point(), 217);
        assert.throws(api.fails, found => found === error);`);
    assert.deepEqual(new Set(output.manifest.bindings.map(row => row.specifier)), new Set(["../native.mjs"]));
});

test("the rules of a class are read, and its file has to export it", () => {
    const rules = { fails: false, reenters: false, thread: "any", requires: "nothing" };
    const make = (type, reject) => compile({ "main.ts": 'import { Box } from "./native"; export function main(): void { const box = new Box(3); box.size(); }',
        "native.ts": "export declare class Box implements ImplicitlyCopyable {\n    constructor(size: int32);\n    size(): int32;\n}\n",
        "native.rules.json": JSON.stringify({ Box: type, "Box.constructor": rules, "Box.size": { ...rules, receiver: { escapes: "no" } } }),
        "native.mjs": "export class Other {} export const size = 1;" }, { reject });
    const box = { category: "handle", identity: true, contains: [["nothing"]] };
    make(box, /^native\.ts@\d+ JS_PROVIDER The native file native\.mjs does not export Box\.\n$/);
    make({ ...box, category: "object" }, /^Wrong value of category of Box in native\.rules\.json/);
    make({ ...box, contains: [["loan", "a", "write"]] }, /^Wrong value of contains of Box/);
    make({ ...box, contains: [] }, /^native\.ts:1:\d+ EXTERNAL02 /);
});

test("a native file can have a place of its own, with any characters in its path", () => {
    const files = moduleOf("a b#%", [{ declaration: "seven(): int32" }]), cwd = sandbox({ "tsonic.json": JSON.stringify({ targets: ["js"], main: "main.ts", source: ".", native: "{path}.{target}", output: "made" }),
        ...files, "main.ts": 'import { seven } from "./a b#%"; export function main(): void { if (seven() !== 7) throw new Error("not seven"); }', "a b#%.js.mjs": "export const seven = () => 7;" });
    const { manifest } = compile({}, { cwd });
    assert.deepEqual(manifest.bindings.map(row => row.specifier), ["../a%20b%23%25.js.mjs"]);
    assert.equal(execute(cwd, 'await import("./out/start.mjs");').stdout, "");
});

test("a native file is loaded when the output is loaded, and works when a function is called", () => {
    const text = `
        import { init } from "./foreign.js";
        export function run(): void { init(); }
        export function plain(): int32 { return 42; }
    `;
    const output = foreign(text, ["run", "plain"], [{ declaration: "init(): void" }], {
        prepare: cwd => write(cwd, "child.mjs", 'export function init() { console.log("ready"); }'),
        native: 'export { init } from "./child.mjs";',
    });
    inert(output);
    const path = "./out/" + output.manifest.entries[0].module;
    const call = `const api = await import("${path}"); if (api.plain() !== 42) throw Error();`;
    assert.equal(execute(output.cwd, call).stdout, "");
    assert.equal(execute(output.cwd, call + "api.run();").stdout, "ready\n");
});
