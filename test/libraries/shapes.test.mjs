import assert from "node:assert/strict";
import { test } from "node:test";
import { build, exercise } from "../support/project.mjs";
import { built, project } from "../support/packages.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

// The ways in which packages of npm write what they export: the format of the types, the format of the file, and `exports`.
// Each package is called through the command.

const common = (types, code, manifest = {}) => ({ manifest: { main: "index.js", types: "index.d.ts", ...manifest }, files: { "index.d.ts": types, "index.js": code } });
const module = (types, code, manifest = {}) => common(types, code, { type: "module", exports: "./index.js", ...manifest });
const says = word => `export declare function say(): "${word}";`;

const shapes = {
    // `export =`
    "single-function": [common("declare function greet(name: string): string; export = greet;", "module.exports = name => 'hi ' + name;"),
        'import { greet } from "single-function";', 'greet("a")', "hi a"],
    "with-members": [common(`declare function open(name: string): string; declare namespace open { function close(name: string): string; const limit: number; interface Options { deep: boolean } } export = open;`,
        "module.exports = Object.assign(name => 'open ' + name, { close: name => 'close ' + name, limit: 3 });"),
        'import { close, limit, open } from "with-members";', '`${open("a")}${close("b")}${limit()}`', "open aclose b3"],
    "single-class": [common("declare class Counter { constructor(first: number); next(): number; static zero(): Counter } export = Counter;",
        "module.exports = class Counter { constructor(first) { this.at = first; } next() { return ++this.at; } static zero() { return new this(0); } };"),
        'import { Counter } from "single-class";', "`${new Counter(4.0).next()}${Counter.zero().next()}`", "51"],
    "single-object": [common("declare const tools: { twice(value: number): number; name: string }; export = tools;", "module.exports = { twice(value) { return value * this.two; }, two: 2, name: 'tools' };"),
        'import { name, twice } from "single-object";', "`${twice(4.0)}${name()}`", "8tools"],
    "single-anonymous": [common("declare const _default: (name: string) => string; export = _default;", "module.exports = name => name + '!';"),
        'import { single_anonymous } from "single-anonymous";', 'single_anonymous("a")', "a!"],
    // `export default`
    "default-function": [module("export default function greet(name: string): string; export declare function other(): string;",
        "export default function greet(name) { return 'hello ' + name; } export const other = () => 'other';"),
        'import { greet as hello, other } from "default-function";', 'hello("a") + other()', "hello aother"],
    "default-class": [module("export default class Box { constructor(text: string); text(): string }", "export default class Box { constructor(text) { this.value = text; } text() { return this.value; } }"),
        'import { Box } from "default-class";', 'new Box("a").text()', "a"],
    "default-alias": [module("declare function start(): string; export { start as default };", "const start = () => 'started'; export { start as default };"),
        'import { start } from "default-alias";', "start()", "started"],
    "@scope/cool-words": [module("declare const _default: (text: string) => string; export default _default;", "export default text => text.toUpperCase();"),
        'import { cool_words } from "@scope/cool-words";', 'cool_words("a")', "A"],
    "hidden-name": [module("declare const _instance: (text: string) => string; export default _instance;", "export default text => text + '?';"),
        'import { hidden_name } from "hidden-name";', 'hidden_name("a")', "a?"],
    "type-and-value": [common(`declare namespace Inner { interface Database { path(): string } interface Maker { new(path: string): Database } }
        declare namespace Database { type Database = Inner.Database } declare const Database: Inner.Maker; export = Database;`,
        "module.exports = class { constructor(path) { this.at = path; } path() { return 'at ' + this.at; } };"),
        'import { Database } from "type-and-value";', 'new Database("a").path()', "at a"],
    "3d-tools": [module("export default function (text: string): string;", "export default text => text + '3';"),
        'import { _3d_tools } from "3d-tools";', '_3d_tools("a")', "a3"],
    "taken": [module("declare function go(text: string): string; export { go as default }; export declare function start(): string;", "export default text => 'go ' + text; export const start = () => 'start';"),
        'import { go as taken_go, start as taken_start } from "taken";', 'taken_go("a") + taken_start()', "go astart"],
    "default-in-common": [common("export default function send(): string; export declare function stop(): string;", "exports.__esModule = true; exports.default = () => 'sent'; exports.stop = () => 'stopped';"),
        'import { send, stop } from "default-in-common";', "send() + stop()", "sentstopped"],
    // The types are a module and the file is not, and the other way round.
    "typed-as-module": [{ manifest: { exports: { types: "./index.d.mts", default: "./index.js" } }, files: {
        "index.d.mts": "export declare function part(): string; declare function main(): string; export { main as default };",
        "index.js": "const main = () => 'main'; main.part = () => 'part'; module.exports = main;" } },
        'import { main as whole, part } from "typed-as-module";', "whole() + part()", "mainpart"],
    "typed-as-common": [{ manifest: { exports: { types: "./index.d.cts", default: "./index.mjs" } }, files: {
        "index.d.cts": "export default function first(): string; export declare function second(): string;",
        "index.mjs": "export default () => 'first'; export const second = () => 'second';" } },
        'import { first, second } from "typed-as-common";', "first() + second()", "firstsecond"],
    "no-type-field": [common("export declare function found(): string;", "export const found = () => 'module';", { module: "index.js" }),
        'import { found } from "no-type-field";', "found()", "module"],
    // `exports` and `typesVersions`
    "two-formats": [{ manifest: { exports: { ".": { import: { types: "./a.d.mts", default: "./a.mjs" }, require: { types: "./b.d.cts", default: "./b.cjs" } } } }, files: {
        "a.d.mts": "export declare function say(text: string): string;", "a.mjs": "export const say = text => 'import ' + text;",
        "b.d.cts": "export declare function say(): number;", "b.cjs": "exports.say = () => 1;" } },
        'import { say as both } from "two-formats";', 'both("a")', "import a"],
    "one-types-file": [{ manifest: { exports: { ".": { types: "./index.d.ts", import: "./index.mjs", require: "./index.cjs" } } }, files: {
        "index.d.ts": says("m").replace('"m"', "string"), "index.mjs": "export const say = () => 'esm';", "index.cjs": "exports.say = () => 'cjs';" } },
        'import { say as beside } from "one-types-file";', "beside()", "esm"],
    "nested": [{ manifest: { exports: { "./part": { browser: "./no.js", node: { import: { types: "./deep/part.d.mts", default: "./deep/part.mjs" }, default: "./no.js" } } } }, files: {
        "deep/part.d.mts": "export default function deep(): string;", "deep/part.mjs": "export default () => 'deep';" } },
        'import { deep } from "nested/part";', "deep()", "deep"],
    "patterns": [{ manifest: { type: "module", exports: { "./*": { types: "./types/*.d.ts", default: "./code/*.js" } } }, files: {
        "types/red.d.ts": "declare const _default: () => string; export default _default;", "code/red.js": "export default () => 'red';" } },
        'import { red } from "patterns/red";', "red()", "red"],
    "versions": [{ manifest: { main: "index.js", types: "old.d.ts", typesVersions: { ">=5.0": { "*": ["new/*"] } } }, files: {
        "old.d.ts": "export declare function old(): string;", "new/old.d.ts": "export declare function fresh(): string;", "index.js": "exports.fresh = () => 'fresh';" } },
        'import { fresh } from "versions";', "fresh()", "fresh"],
    "commonjs-legacy": [{ manifest: { main: "./lib/start" }, files: { "lib/start.js": "exports.legacy = () => 'legacy';", "lib/start.d.ts": "export function legacy(): string;" } },
        'import { legacy } from "commonjs-legacy";', "legacy()", "legacy"],
    // Words that Tsonic does not take as a name
    "reserved": [module(`declare function _enum(package: string): string; export { _enum as enum }; declare function gone(static: string, interface?: string): string; export { gone as delete };
        declare const none: string; export { none as null }; export declare function string(text: string): string;
        export interface Options { default: string; class?: string; } export declare function shown(options: Options): string;
        export declare class Store { constructor(); delete(name: string): string; default: string }`,
        `const own = text => "own " + text; export { own as enum }; const gone = (a, b = "none") => a + b; export { gone as delete }; const none = "null"; export { none as null }; export const string = own;
        export const shown = options => options.default + options.class; export class Store { default = "at"; delete(name) { return "no " + name; } }`),
        'import * as words from "reserved"; import { enum as listed, Options, Store } from "reserved";',
        '`${words.enum("a")} ${listed("b")} ${words.delete("c")} ${words.delete("d", "e")} ${words.null()} ${words.string("f")} ${words.shown(named())} ${new Store().delete("g")} ${new Store().default()}`',
        "own a own b cnone de null own f xy no g at"],
};
const packages = Object.fromEntries(Object.entries(shapes).map(([name, [row]]) => [name, row]));

test("every way to write exports is called through the command", () => {
    const rows = Object.values(shapes);
    const output = built(packages, rows.map(([, line]) => line).join("\n") + `
        function named(): Options { let options = new Options("x"); options.class = "y"; return options; }\nexport function all(): string[] { return [${rows.map(([, , call]) => call).join(", ")}]; }\n`, ["all"]);
    exercise(output, `const found = [...api.all()], names = ${JSON.stringify(Object.keys(shapes))}, expected = ${JSON.stringify(rows.map(row => row[3]))};
        assert.deepEqual(Object.fromEntries(names.map((name, at) => [name, found[at]])), Object.fromEntries(names.map((name, at) => [name, expected[at]])));`);
});

const refused = (source, reject) => built({ ...packages, "only-types": { manifest: { types: "index.d.ts" }, files: { "index.d.ts": "export interface Settings { deep?: boolean } export declare function make(): string;" } } },
    source + " export function main(): void { }", null, { reject });

test("the name that an export without a name has is said, if a program writes that of the module", () => {
    refused('import { default_function } from "default-function";', /LINK10 "default_function".*its default export is called greet here/);
    refused('import { default_function } from "default-function"; import { nested } from "nested/part";', /LINK03 "nested"/);
});

test("a package that has only types gives its types, and no function", () => {
    const only = 'import { make } from "only-types"; export function run(): string { return make(); }';
    refused(only, /LINK10 "make".*the package has only types, and no file that Node can load/);
    built({ "only-types": { manifest: { types: "index.d.ts" }, files: { "index.d.ts": "export interface Settings { deep?: boolean }" } } },
        'import type { Settings } from "only-types"; export function run(value: Settings): boolean { return value.deep ?? false; }', ["run"]);
});

test("a package that is installed without anything for a name is not called missing", () => {
    refused('import { a } from "nested"; import { b } from "no-such/part";', /The package nested is installed, but it has no code or types for the name nested\.[^]*No installed package provides the name no-such\/part\./);
});

test("a name that no package provides is LINK07 with its reason", () => {
    const cwd = project();
    for (const name of ["js:globals", "js:noSuchModule", "acme:part"]) {
        writeFileSync(join(cwd, "main.ts"), `import { Date } from "${name}"; export function main(): void { }`);
        const { stderr } = build(cwd, {}, 1);
        assert.match(stderr, new RegExp(`LINK07 "${name}".*No installed package provides the name ${name}\\. A package does with the name ${name.split(":")[0]}: in`));
        assert.doesNotMatch(stderr, /@tsonic/);
    }
});
