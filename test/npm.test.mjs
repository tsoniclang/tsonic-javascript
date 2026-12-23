import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { compile, exercise, execute, run, sandbox, text } from "./support/project.mjs";

// Programs that call functions of Node and of packages. The real compiler checks and writes them, and Node runs them.

// A project with the types of Node and with packages: { name: { types, code } }.
function project(packages = {}) {
    const cwd = sandbox();
    mkdirSync(join(cwd, "node_modules"));
    symlinkSync(resolve("node_modules/@tsonic/host/node_modules/@types"), join(cwd, "node_modules/@types"));
    for (const [name, { types, code }] of Object.entries(packages)) {
        const at = join(cwd, "node_modules", name);
        mkdirSync(at, { recursive: true });
        writeFileSync(join(at, "package.json"), JSON.stringify({ name, version: "1.0.0", type: "module", exports: { types: "./index.d.ts", default: "./index.js" } }));
        writeFileSync(join(at, "index.d.ts"), types);
        writeFileSync(join(at, "index.js"), code);
    }
    return cwd;
}
function built(packages, source, names, options) {
    const cwd = project(packages);
    writeFileSync(join(cwd, "main.ts"), source);
    return compile({}, { cwd, names, ...options });
}

test("a program uses functions of Node", () => {
    const output = built({}, `
        import { existsSync, readFileSync, writeFileSync } from "node:fs";
        import * as paths from "node:path";
        export function copy(folder: string, from: string, to: string): string {
            const path = paths.join(folder, from);
            const target = paths.join(folder, to);
            if (!existsSync(path)) return paths.basename(path);
            writeFileSync(target, readFileSync(path, "utf8"));
            return readFileSync(target, "utf8");
        }
        export function read(path: string): string { return readFileSync(path, "utf8"); }
        export function readable(path: string): boolean { try { readFileSync(path, "utf8"); return true; } catch { return false; } }
    `, ["copy", "read", "readable"]);
    writeFileSync(join(output.cwd, "a.txt"), "text");
    exercise(output, `
        assert.equal(api.copy(process.cwd(), "a.txt", "b.txt"), "text");
        assert.equal(api.copy(process.cwd(), "c.txt", "b.txt"), "c.txt");
        assert.throws(() => api.read("none"), error => error instanceof Error && error.message.startsWith("ENOENT: no such file"));
        assert.deepEqual([api.readable("a.txt"), api.readable("none")], [true, false]);
    `);
    assert.deepEqual([...new Set(output.manifest.bindings.map(row => row.specifier))].sort(), ["node:fs", "node:path"]);
});

const words = {
    types: `export declare function pick(list: string, at?: number): string | undefined;
        export declare function show(value: string | null): string | null;
        export declare function kind(value: string | number | boolean): string;
        export declare function either(yes: boolean): string | number;
        export declare function run(call: (text: string | undefined, count: number) => string | number): string;
        export declare function next(): () => string;
        export declare function broken(kind: "error" | "text" | "nothing"): void;
        export declare const version: string; export declare function half(): string;
        declare const all: { limit: number; name?: string; size(text: string): number };
        export default all;`,
    code: `export const seen = [];
        export const pick = (...inputs) => { seen.push(["pick", ...inputs]); return inputs[0][inputs[1] ?? 0]; };
        export const show = value => { seen.push(["show", value]); return value; };
        export const kind = value => typeof value;
        export const either = yes => yes ? "word" : 4;
        export const run = call => { const made = call("a", 1), other = call(undefined, 2); return typeof made + made + typeof other + other; };
        export const next = () => { let count = 0; return () => { count += 1; if (count === 2) throw "again"; return "!"; }; };
        export const broken = kind => { throw kind === "error" ? new TypeError("an error") : kind === "text" ? "a text" : undefined; };
        export const version = "1.2", half = () => "\\ud800";
        const all = { limit: 1, size(text) { return text.length * this.limit; } };
        export default all;`,
};

test("options, objects, lists and bytes of Node", () => {
    const output = built({}, `
        import { existsSync, lstatSync, MakeDirectoryOptions, mkdirSync, readdirSync, readFileSync, rmSync, RmOptions, Stats, statSync, writeFileSync } from "node:fs";
        import { createHash, randomBytes } from "node:crypto";
        import { argv } from "node:process";
        export function make(path: string): boolean {
            let options = new MakeDirectoryOptions();
            options.recursive = true;
            mkdirSync(path, options);
            return statSync(path).isDirectory();
        }
        export function plain(path: string): boolean { try { mkdirSync(path, new MakeDirectoryOptions()); return true; } catch { return false; } }
        function sizeOf(found: Stats): float64 { return found.isFile() ? found.size() : -1; }
        export function size(path: string): float64 { const found = lstatSync(path); return sizeOf(found); }
        export function names(path: string): string { let found = readdirSync(path); found.add("more"); return found.join(","); }
        export function copy(from: string, to: string): float64 {
            let bytes = readFileSync(from);
            bytes.add(33);
            writeFileSync(to, bytes);
            const whole = size(to);
            writeFileSync(to, bytes.slice(1, 3));
            return whole;
        }
        export function digest(text: string): string { const bytes = text.toBytes(); return createHash("sha256").update(bytes).digest("hex"); }
        export function random(): uint32 { return randomBytes(12).count; }
        export function inputs(): boolean { return argv().count > 1; }
        export function remove(path: string): boolean {
            let options = new RmOptions();
            options.force = true;
            options.recursive = true;
            rmSync(path, options);
            return existsSync(path);
        }
    `, ["make", "plain", "size", "names", "copy", "digest", "random", "inputs", "remove"]);
    exercise(output, `
        import { createHash } from "node:crypto"; import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
        assert.equal(api.make("one/two/three"), true); assert.equal(api.plain("four/five"), false); assert.equal(api.plain("four"), true);
        writeFileSync("one/a.txt", "text");
        assert.equal(api.size("one/a.txt"), 4); assert.equal(api.size("one"), -1);
        assert.equal(api.names("one"), "a.txt,two,more");
        assert.equal(api.copy("one/a.txt", "one/b.txt"), 5); assert.equal(readFileSync("one/b.txt", "utf8"), "ex");
        assert.equal(api.digest("é"), createHash("sha256").update("é").digest("hex"));
        assert.equal(api.random(), 12); assert.equal(api.inputs(), true);
        assert.equal(api.remove("one"), false);
    `);
    const file = text(output, output.manifest.entries[0].module);
    assert.equal(file.match(/^function give/gm).length, 2);
});

const shapes = {
    types: `export interface Style { readonly mode: "thin" | "wide"; color?: "red" | "blue"; width?: number; label: string | null; fixed: true; rate: 0.5; }
        export interface Note { text: string; tags?: string[] }
        export declare class Shape { constructor(name: string, sides?: number); static square(name: string): Shape; name: string; readonly sides: number;
            get area(): number; set area(value: number); parts(): Shape[]; grow(by: number): this; owner(): Shape | undefined; }
        export declare class Circle extends Shape { constructor(); round(): boolean; }
        export declare function draw(shape: Shape, style: Style): string;
        export declare function note(value: Note): void;
        export declare function rows(list: string[][]): string[][];
        export declare function maybe(list: string[] | null): number;
        export declare function either(which: number): string | string[] | null;
        export declare function mixed(which: number): Shape | string | Uint8Array | undefined;
        export declare function double(which: number): Shape[] | Shape;
        export declare function later(ms: number, value: string): Promise<string>;
        export declare function never(ms: number): Promise<void>;
        export declare function many(ms: number): Promise<string[] | undefined>;
        export declare function finish(work: Promise<string>): void;
        export declare const result: string;
        export declare function failure(text: string): Error;
        export declare function shown(error: Error): string;`,
    code: `export const seen = [];
        export class Shape { constructor(name, sides = 3) { if (name === "") throw "a name is needed"; this.name = name; this.sides = sides; this.area = 1; }
            static square(name) { return new this(name, 4); } parts() { return [this, new Shape("part")]; } grow(by) { this.area *= by; return this; }
            owner() { return this.sides === 3 ? undefined : this; } }
        export class Circle extends Shape { constructor() { super("circle", 0); } round() { return true; } }
        export const draw = (shape, style) => { seen.push(style); return shape.name + style.mode; };
        export const note = () => {};
        const kept = [["kept"]];
        export const rows = list => { seen.push(list); list[0][0] = "changed"; list.push(["new"]); return kept; };
        export const maybe = list => list.length;
        export const either = which => [null, "text", ["a", "b"]][which] ?? undefined;
        export const mixed = which => [new Shape("mixed"), "text", Buffer.from("abc"), undefined][which];
        export const double = which => which === 0 ? [new Shape("a"), new Shape("b")] : new Shape("one");
        export const later = (ms, value) => new Promise((resolve, reject) => setTimeout(() => value === "bad" ? reject("late") : resolve(value), ms));
        export const never = async () => 5;
        export const many = async ms => ms === 0 ? undefined : ["a", "b"];
        export let result = ""; export const finish = work => { work.then(value => { result = value; }, error => { result = error.message; }); };
        export const failure = text => new TypeError(text); export const shown = error => error.name + error.message;`,
};

test("classes of a package with their members", () => {
    const output = built({ shapes }, `
        import { Circle, draw, Shape, Style } from "shapes";
        export function name(text: string): string { return new Shape(text).name(); }
        export function sides(): float64 { return Shape.square("a").sides() * 10 + new Shape("b", 5).sides(); }
        export function area(): float64 { const shape = new Shape("a"); shape.area(4); shape.grow(2).grow(3); return shape.area(); }
        export function same(): boolean { const shape = new Shape("a"); const copy = shape; copy.name("b"); return shape.name() === "b" && shape.parts()[0].name() === "b"; }
        export function owner(square: boolean): boolean { const shape = square ? Shape.square("a") : new Shape("a"); return shape.owner() !== null; }
        export function base(): float64 { const circle = new Circle(); return circle.round() ? circle.asBase().sides() : 1; }
        export function drawn(all: boolean): string {
            let style = new Style("wide", all ? "label" : null);
            if (all) style.width = 2;
            const other = style;
            style.width = null;
            return draw(new Shape("a"), other);
        }
    `, ["name", "sides", "area", "same", "owner", "base", "drawn"]);
    exercise(output, `
        import { seen } from "shapes";
        assert.equal(api.name("a"), "a"); assert.throws(() => api.name(""), /^Error: a name is needed$/);
        assert.equal(api.sides(), 45); assert.equal(api.area(), 24); assert.equal(api.same(), true);
        assert.deepEqual([api.owner(true), api.owner(false), api.base()], [true, false, 0]);
        assert.equal(api.drawn(true), "awide"); assert.equal(api.drawn(false), "awide");
        assert.deepEqual(seen, [{ mode: "wide", label: "label", fixed: true, rate: 0.5, width: 2 }, { mode: "wide", label: null, fixed: true, rate: 0.5 }]);
    `);
});

test("lists, unions and errors are converted on both ways", () => {
    const output = built({ shapes }, `
        import { double, either, failure, maybe, mixed, rows, Shape, shown } from "shapes";
        export function nested(): string {
            let own: string[][] = [["a", "b"], ["c"]];
            let got = rows(own);
            got[0].add("mine");
            const again = rows(own.slice(1));
            return \`\${own[0].join("+")}\${own.count},\${got[0].join("+")},\${again[0].join("+")}\`;
        }
        export function count(): float64 { const list = ["a"]; return maybe(list); }
        export function one(which: float64): string { const value = either(which); return value === null ? "none" : is<string>(value) ? value : value.join("+"); }
        export function kind(which: float64): string {
            const value = mixed(which);
            if (value === null) return "none";
            if (is<string>(value)) return value;
            return is<Shape>(value) ? value.name() : string.fromBytes(value) ?? "broken";
        }
        export function two(which: float64): string { const value = double(which); return is<Shape>(value) ? value.name() : value[1].name(); }
        export function error(): string { const found = failure("a"); return found.message + shown(found) + shown(new Error("b")); }
    `, ["nested", "count", "one", "kind", "two", "error"]);
    exercise(output, `
        import { seen } from "shapes";
        assert.equal(api.nested(), "a+b2,kept+mine,kept"); assert.deepEqual(seen, [[["changed", "b"], ["c"], ["new"]], [["changed"], ["new"]]]);
        assert.equal(api.count(), 1);
        assert.deepEqual([0, 1, 2].map(api.one), ["none", "text", "a+b"]);
        assert.deepEqual([0, 1, 2, 3].map(api.kind), ["mixed", "text", "abc", "none"]);
        assert.deepEqual([0, 1].map(api.two), ["b", "one"]);
        assert.equal(api.error(), "aTypeErroraErrorb");
    `);
});

test("a program waits for a promise of a library, and a library for a task", () => {
    const output = built({ shapes }, `
        import { finish, later, many, never } from "shapes";
        export async function twice(value: owned<string>): Task<string> { return (await later(1, value)) + (await later(1, value)); }
        export async function caught(): Task<string> { try { return await later(1, "bad"); } catch (error) { return error.message; } }
        export async function count(ms: owned<float64>): Task<uint32> { await never(1); const found = await many(ms); return found === null ? 0 : found.count; }
        export function given(value: string): void { const own = value; finish(twice(own)); }
        export function dropped(): void { const work = later(1, "bad"); }
    `, ["twice", "caught", "count", "given", "dropped"]);
    exercise(output, `
        import * as shapes from "shapes";
        const settle = task => new Promise((resolve, reject) => task.take(({ ok, value }) => ok ? resolve(value) : reject(value)));
        assert.equal(await settle(api.twice("a")), "aa"); await assert.rejects(settle(api.twice("bad")), /^Error: late$/);
        assert.equal(await settle(api.caught()), "late"); assert.deepEqual([await settle(api.count(0)), await settle(api.count(1))], [0, 2]);
        api.dropped(); api.given("b"); await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(shapes.result, "bb");
        api.given("bad"); await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(shapes.result, "late");
    `);
});

const generic = {
    types: `export declare function first<T>(list: T[]): T | undefined;
        export declare function same<T>(value: T): T;
        export declare function groups<T>(list: T[], size: number): T[][];
        export declare function after<T>(ms: number, value: T): Promise<T>;
        export declare function either<T>(list: T[], whole: boolean): T[] | string;`,
    code: `export const seen = [];
        export const first = list => list[0];
        export const same = value => { seen.push(value); return value; };
        export const groups = (list, size) => { const made = []; while (list.length > 0) made.push(list.splice(0, size)); return made; };
        export const after = (ms, value) => new Promise(resolve => setTimeout(resolve, ms, value));
        export const either = (list, whole) => whole ? list : "none";`,
};

test("a program chooses the types of a function of a library", () => {
    const output = built({ generic }, `
        import { after, either, first, groups, same } from "generic";
        export function wide(): string { let list: int64[] = [1, 2, 3]; const all = groups(list, 2); list.add(4); return \`\${all.count}\${all[1][0]}\`; }
        export function one(empty: boolean): string { let list: string[] = []; if (!empty) list.add("x"); return first(list) ?? "none"; }
        export function whole(): string { const big: int64 = 5; const flag: boolean = same(true); return \`\${same(big)}\${flag}\${same("text")}\`; }
        export function bytes(): string {
            const list: uint8[] = [1, 2, 3, 4, 5];
            const all = groups(list, 2);
            const part = groups(list.slice(1, 3), 2);
            const back = either(list, true);
            const size: uint32 = is<string>(back) ? 0 : back.count;
            return \`\${all.count}\${all[0].count}\${all[2][0]} \${part[0].count}\${part[0][1]} \${size}\${first(list) ?? 9}\`;
        }
        export function text(): string { const list: uint8[] = [1]; const back = either(list, false); return is<string>(back) ? back : "list"; }
        export async function later(): Task<int32> { const seven: int32 = 7; return (await after(1, seven)) + 1; }
    `, ["wide", "one", "whole", "bytes", "text", "later"]);
    exercise(output, `
        import { seen } from "generic";
        assert.equal(api.wide(), "23");
        assert.deepEqual([api.one(false), api.one(true)], ["x", "none"]);
        assert.equal(api.whole(), "5truetext"); assert.deepEqual(seen, [true, 5n, "text"]);
        assert.equal(api.bytes(), "325 23 51"); assert.equal(api.text(), "none");
        assert.deepEqual(await new Promise(resolve => api.later().take(resolve)), { ok: true, value: 8 });
    `);
    // The types do not say whether the library calls a function that is a T.
    built({ generic }, 'import { same } from "generic"; export function main(): void { const call = same<() => void>(() => { }); }', null, { reject: /LINK10 "same"/ });
});

test("what plain data and a slice cannot say is refused with its reason", () => {
    const refused = (source, reject) => built({ shapes }, source, null, { reject });
    refused('import { maybe } from "shapes"; export function main(): void { maybe(null); }', /LINK10 "maybe" .*can be null/);
    refused('import { Style } from "shapes"; export function main(): void { const style = new Style("high", null); }', /EXTERNAL03/);
    refused('import { Style } from "shapes"; export function main(): void { let style = new Style("thin", null); style.mode = "high"; }', /ACCESS|FIELD/);
    refused('import { Style } from "shapes"; export function main(): void { let style = new Style("thin", null); style.color = "red"; }', /a list of values for a field/);
    // The field with a list has no place in a value that is copied, so it is left out and the rest stays.
    refused('import { Note } from "shapes"; export function main(): void { let value = new Note("a"); value.tags = null; }', /not supported yet/);
});

test("a text and bytes mean their own part of a union, also if another part takes any list", () => {
    const list = "string | Uint8Array | Iterable<string | Uint8Array>", types = `export declare function write(data: ${list}): string;
        export declare function either(data: ${list}): string; export declare function either(data: string[]): number;`;
    const sample = { types, code: "export const write = data => typeof data === \"string\" ? data : Buffer.from(data).toString(); export const either = write;" };
    const refused = (source, reject) => built({ sample }, 'import { either, write } from "sample"; export function main(): void { ' + source + " }", null, { reject });
    exercise(built({ sample }, `import { either, write } from "sample"; export function text(): string { return write("a") + either("b"); }
        export function bytes(): string { const data = "c".toBytes(); return write(data); }`, ["text", "bytes"]), 'assert.deepEqual([api.text(), api.bytes()], ["ab", "c"]);');
    refused('const list: string[] = ["a"]; write(list);', /LINK10|CALL0\d/);
    // The second signature is not the one that TypeScript takes.
    refused('const list: string[] = ["a"]; either(list);', /LINK10 "either"/);
});

test("a whole text belongs to the first signature that takes any text", () => {
    const made = types => ({ sample: { types, code: "export const f = value => value.length;" } });
    const [any, own] = ["export declare function f(x: string | Iterable<string>): number;", "export declare function f(x: string): string;"];
    const source = 'import { f } from "sample"; export function count(): float64 { return f("abc"); }';
    exercise(built(made(any + own), source, ["count"]), "assert.equal(api.count(), 3);");
    // Here the first signature takes the text too, but no declaration has it. The second one is not what TypeScript takes.
    for (const first of ["Iterable<string>", '"b" | Iterable<string>', "`a${string}` | Iterable<string>"]) {
        const text = 'import { f } from "sample"; export function main(): void { const value = f("abc"); }';
        built(made("export declare function f(x: " + first + "): number;" + own), text, null, { reject: /LINK10 "f"/ });
    }
});

// A-447.
test("a function that never returns selects its own signature", () => {
    const never = "export declare function invoke(run: () => never): never;", other = "export declare function invoke(run: () => void): void;";
    const sample = types => ({ sample: { types, code: "export const invoke = run => run();" } });
    const source = input => 'import { invoke } from "sample"; function named(): void {} export function main(): void { invoke(' + input + "); named(); }";
    for (const input of ["named", "() => {}"]) {
        exercise(built(sample(never + other), source(input), ["main"]), "api.main();");
        built(sample(never), source(input), null, { reject: /BODY01|CALL0\d/ });
    }
});

test("values are converted on their way into a library and back", () => {
    const output = built({ words }, `
        import { either, kind, next, pick, show, version } from "words";
        export function first(list: string): string { return pick(list) ?? "none"; }
        export function at(list: string, position: float64): string { return pick(list, position) ?? "none"; }
        export function shown(value: string | null): string | null { return show(value); }
        export function kinds(which: int32): string { return which === 0 ? kind("a") : which === 1 ? kind(1) : kind(true); }
        export function made(yes: boolean): string { const value = either(yes); return is<string>(value) ? value : "number"; }
        export function called(): string { let call = next(); return call(); }
        export function known(): string { return version(); }
    `, ["first", "at", "shown", "kinds", "made", "called", "known"]);
    exercise(output, `
        import { seen } from "words";
        assert.equal(api.first("xyz"), "x"); assert.equal(api.first(""), "none");
        assert.equal(api.at("xyz", 2), "z"); assert.equal(api.at("xyz", 9), "none");
        assert.deepEqual(seen.splice(0), [["pick", "xyz"], ["pick", ""], ["pick", "xyz", 2], ["pick", "xyz", 9]]);
        assert.equal(api.shown("a"), "a"); assert.equal(api.shown(null), null);
        assert.deepEqual([0, 1, 2].map(api.kinds), ["string", "number", "boolean"]);
        assert.equal(api.made(true), "word"); assert.equal(api.made(false), "number");
        assert.equal(api.called(), "!");
        assert.equal(api.known(), "1.2");
    `);
});

test("a function of a library outlives the variables it was made with", () => {
    const makers = {
        types: `export declare function log(name: string, loud: boolean): (text: string) => string;
            export declare function both(lists: string[], more: readonly string[]): () => string;
            export declare function add(first: number): (second: number, name: string) => (third: number) => string;
            export declare function maybe(yes: boolean): (() => string) | undefined;
            export declare function all(count: number): (() => number)[];
            export declare class Source { reader(prefix: string): () => string; get<T>(value: T, other: T): T; next: () => number; }
            export declare function open(name: string): Source;`,
        code: `export const log = (name, loud) => text => name + ":" + (loud ? text.toUpperCase() : text);
            export const both = (lists, more) => () => [...lists, ...more].join();
            export const add = first => (second, name) => third => name + (first + second + third);
            export const maybe = yes => yes ? () => "yes" : undefined;
            export const all = count => Array.from({ length: count }, (_, index) => () => index);
            class Source { count = 0; constructor(name) { this.name = name; this.next = () => { this.count += 1; return this.count; }; }
                reader(prefix) { return () => prefix + this.name; } get(value) { return value; } }
            export const open = name => new Source(name);`,
    };
    const output = built({ makers }, `
        import { add, all, both, log, maybe, open } from "makers";
        function logger(): (text: string) => string { const name = "a"; return log(name, true); }
        function reader(): () => string { const source = open("s"); return source.reader("p"); }
        export function logged(): string { const call = logger(); return \`\${call("x")}\${call("y")}\`; }
        export function read(): string { const call = reader(); return \`\${call()}\${open("t").reader("q")()}\`; }
        export function lists(): string { const own: string[] = ["a"]; const more: string[] = ["b", "c"]; const call = both(own, more); return call(); }
        export function added(): string { const step = add(1); const last = step(2, "n"); return last(4); }
        export function some(yes: boolean): string { const call = maybe(yes); return call === null ? "no" : call(); }
        export function sum(): float64 { const calls = all(4); let total: float64 = 0; for (const call of calls) total += call(); return total; }
        export function same(): string { return open("s").get<string>("a", "b"); }
        export function next(): float64 { const source = open("s"); source.next(); return source.next(); }
    `, ["logged", "read", "lists", "added", "some", "sum", "same", "next"]);
    exercise(output, `
        assert.deepEqual([api.logged(), api.read(), api.lists(), api.added(), api.some(true), api.some(false), api.sum(), api.same(), api.next()],
            ["a:Xa:Y", "psqt", "a,b,c", "n7", "yes", "no", 6, "a", 2]);
    `);
});

test("a value of any type is an Unknown, and the program asks what it is", () => {
    const values = {
        types: `export declare function get(name: string): any;
            export declare function kind(value: unknown): string;
            export declare function maker(): (value: any) => unknown;`,
        code: `const values = { text: "a", half: "\\ud800", number: 3, big: 12n, none: undefined, empty: null, list: [1], yes: true, tagged: { tag: 2, value: "x" } };
            export const get = name => values[name];
            export const kind = value => value === null ? "null" : typeof value;
            export const maker = () => value => value === null ? undefined : value;`,
    };
    const output = built({ values }, `
        import { get, kind, maker } from "values";
        export function text(name: string): string | null { return get(name).asString(); }
        export function number(name: string): int32 | null { return get(name).asNumber<int32>(); }
        export function truth(name: string): boolean | null { return get(name).asBoolean(); }
        export function absent(name: string): boolean { return get(name).isAbsent(); }
        export function kinds(): string { return \`\${kind(Unknown.from("a"))} \${kind(Unknown.from(1))} \${kind(Unknown.from(null))} \${kind(get("none"))} \${kind(get("list"))}\`; }
        export function through(): boolean { const call = maker(); return call(Unknown.from(null)).isAbsent(); }
    `, ["text", "number", "truth", "absent", "kinds", "through"]);
    exercise(output, `
        assert.deepEqual(["text", "half", "number", "none", "list"].map(api.text), ["a", null, null, null, null]);
        assert.deepEqual(["number", "big", "text"].map(api.number), [3, 12, null]);
        assert.deepEqual([api.truth("yes"), api.truth("text")], [true, null]);
        assert.deepEqual(["none", "empty", "text", "list"].map(api.absent), [true, true, false, false]);
        assert.equal(api.kinds(), "string number null null object");
        assert.equal(api.through(), true);
    `);
});

test("everything that a library throws is an error of the program", () => {
    const output = built({ words }, `
        import { broken, half, next } from "words";
        export function error(): void { broken("error"); }
        export function text(): void { broken("text"); }
        export function nothing(): void { broken("nothing"); }
        export function unfit(): string { return half(); }
        export function handled(): boolean { try { broken("nothing"); return false; } catch { return true; } }
        export function later(): void { let call = next(); call(); call(); }
    `, ["error", "text", "nothing", "handled", "later", "unfit"]);
    exercise(output, `
        for (const [name, message] of [["error", /^an error$/], ["text", /^a text$/], ["nothing", /./], ["later", /^again$/], ["unfit", /half of a surrogate pair/]]) {
            assert.throws(api[name], error => error instanceof Error && message.test(error.message), name);
        }
        assert.equal(api.handled(), true);
    `);
});

test("a library calls the functions of a program", () => {
    const calls = {
        types: `export declare function map<T, U>(list: readonly T[], call: (item: T, index: number, list: T[]) => U): U[];
            export declare function inner(call: (text: string, again: (text: string) => string) => string): string;
            export declare function nested(call: (depth: number) => string): string;
            export declare function pass(value: string, call: (value: string, next: (value: string) => void) => void): string;
            export declare function all(calls: (() => string)[]): string;
            export declare function keep(call: () => string): void;
            export declare function kept(): string;
            export declare function tried(call: () => void): string;
            export declare function again(depth: number): string;`,
        code: `export const map = (list, call) => list.map(call);
            export const inner = call => call("a", text => text + "!");
            let deep = null;
            export const nested = call => { deep = call; return call(3); };
            export const again = depth => deep(depth);
            export const pass = (value, call) => { let result = "none"; call(value, next => { result = next; }); return result; };
            export const all = calls => calls.map(call => call()).join();
            let held; export const keep = call => { held = call; }; export const kept = () => held();
            export const tried = call => { try { call(); return "none"; } catch (error) { return error.message; } };`,
    };
    const output = built({ calls }, `
        import { again, all, inner, keep, kept, map, nested, pass, tried } from "calls";
        export function doubled(): float64 { let sum: float64 = 0; for (const n of map<float64, float64>([1, 2, 3], (n, index, list) => n * 2 + index)) sum += n; return sum; }
        export function named(end: string): string { const tail = end.trim(); return map<string, string>(["a", "b"], move((x, index, list) => \`\${x}\${tail}\`)).join(","); }
        export function library(): string { return inner((text, call) => call(call(text))); }
        // The library calls the function again before the first call has returned.
        export function deep(): string { return nested((depth) => { if (depth === 0) return "."; const before = \`<\${depth}\`; const inside = again(depth - 1); return \`\${before}\${inside}>\`; }); }
        export function passed(): string { return pass("a", (value, next) => { next(\`\${value}b\`); }); }
        export function list(): string { return all([() => "a", () => "b"]); }
        function store(text: string): void { const own = text.trim(); keep(move(() => own)); }
        export function later(): string { store(" x "); return \`\${kept()}\${kept()}\`; }
        export function failed(): string { return tried(() => { throw new Error("bad"); }); }
    `, ["doubled", "named", "library", "deep", "passed", "list", "later", "failed"]);
    exercise(output, `
        assert.deepEqual([api.doubled(), api.named(" z "), api.library(), api.deep(), api.passed(), api.list(), api.later(), api.failed()],
            [15, "az,bz", "a!!", "<3<2<1.>>>", "ab", "a,b", "xx", "bad"]);
    `);
    // What the function captures is only read, and a function that the library can keep owns it.
    const refused = (body, reject) => built({ calls }, 'import { keep, tried } from "calls"; export function go(text: string): void { const own = text.trim(); let count: int32 = 0; ' + body + " }", ["go"], { reject });
    refused("tried(() => { count += 1; });", /ARROW02/);
    refused("tried(move(() => { count += 1; }));", /ARROW02/);
    refused("keep(() => own);", /ORIGIN02/);
});

test("a library calls an async function of a program again while it waits", () => {
    const both = {
        types: `export declare function both(call: (name: string) => Promise<string>): Promise<string>;
            export declare function wait(turns: number): Promise<void>;`,
        code: `export const wait = async turns => { for (let turn = 0; turn < turns; turn += 1) await null; };
            export const both = async call => { const first = call("a"), second = call("b"); return [await second, await first].join(); };`,
    };
    const output = built({ both }, `
        import { both, wait } from "both";
        export async function main(end: owned<string>): Task<string> {
            const tail = end.trim();
            return await both(move(async (name: string) => {
                const own = tail;
                const seen = name.trim();
                await wait(name === "a" ? 6 : 2);
                return \`\${seen}\${own}\`;
            }));
        }
    `, ["main"]);
    exercise(output, `
        const answer = await new Promise((resolve, reject) => api.main("!").take(({ ok, value }) => ok ? resolve(value) : reject(value)));
        assert.equal(answer, "b!,a!");
    `);
    built({ both }, `
        import { both, wait } from "both";
        export async function go(end: owned<string>): Task<string> {
            const tail = end.trim();
            return await both(move(async (name: string) => { await wait(1); return tail; }));
        }
    `, ["go"], { reject: /SUSPEND03/ });
});

test("a function is a value, and the function that calls the library is written once in a module", () => {
    const output = built({ words }, `
        import { show } from "words";
        function use(call: (value: string | null) => string | null, value: string): string { return call(value) ?? "none"; }
        export function twice(value: string): string { return use(show, show(value) ?? "none"); }
    `, ["twice"]);
    exercise(output, 'assert.equal(api.twice("a"), "a");');
    const file = text(output, output.manifest.entries[0].module);
    assert.equal(file.match(/^function show/gm).length, 1);
    assert.equal(file.match(/^import .*"words"/gm).length, 1);
});

test("a call that could mean something left out, and a name that is not there, are refused", () => {
    const types = "export declare function f(value: string): void; export declare function f(value: Map<string, string>): void; export declare class Box<T> { size: T }";
    const packages = { sample: { types, code: "export const f = () => {};" } };
    const refused = (source, reject) => built(packages, source, null, { reject });
    refused('import { g } from "sample"; export function main(): void { g(); }', /LINK03/);
    refused('import { Box } from "sample"; export function main(): void { const box = new Box<string>(); }', /LINK10.*not supported yet: type parameters/);
    refused('import { f } from "none"; export function main(): void { f(); }', /LINK07 .*There is no package none in node_modules\./);
    const output = built(packages, 'import { f } from "sample"; export function main(): void { f("a"); }', null);
    assert.deepEqual(output.manifest.bindings.map(row => [row.name, row.specifier]), [["f", "sample"]]);
});

test("the output has to load the package that was described", () => {
    const cwd = project({ words });
    writeFileSync(join(cwd, "main.ts"), 'import { version } from "words"; export function main(): void { if (version() !== "1.2") throw new Error("other"); }');
    // Another copy of the package is nearer to this output.
    const at = join(cwd, "inner/node_modules/words"), driver = resolve("dist/driver.js");
    mkdirSync(at, { recursive: true });
    for (const [name, content] of [["package.json", JSON.stringify({ name: "words", version: "2.0.0", type: "module", exports: { types: "./index.d.ts", default: "./index.js" } })], ["index.d.ts", words.types], ["index.js", words.code]]) {
        writeFileSync(join(at, name), content);
    }
    const { stderr } = run(cwd, [driver, "--out", "inner/out", "--app", "main.ts"], { status: 1 });
    assert.match(stderr, /^JS_PROVIDER version of \S+ is in a copy of words that the output cannot load\n$/);
    run(cwd, [driver, "--out", "outer/deep/out", "--app", "main.ts"]);
    assert.equal(execute(cwd, 'await import("./outer/deep/out/start.mjs");').stdout, "");
});
