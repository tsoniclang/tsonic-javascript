import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { describeModules } from "../cli/describe.js";
import { linkLibraries } from "../cli/links.js";
import { answer, loader } from "../cli/npm.js";
import { support, supported } from "../cli/support.js";
import { describe, find } from "../libraries/describe.mjs";
import { contentOf } from "../libraries/homes.mjs";
import { StandIn } from "./support/standin.mjs";

// These tests use a stand-in for the functions that take descriptions. `npm.test.mjs` has the programs.

mkdirSync(".temp", { recursive: true });
const everything = { ...support, classes: true, data: true };

// A project with the packages of test/libraries/packages and the types of Node, and with a package `sample` of these types.
function installed(types = "export {};") {
    const made = mkdtempSync(resolve(".temp/describe-")), sample = join(made, "node_modules/sample");
    cpSync(new URL("libraries/packages/", import.meta.url), join(made, "node_modules"), { recursive: true });
    symlinkSync(resolve("node_modules/@tsonic/host/node_modules/@types"), join(made, "node_modules/@types"));
    mkdirSync(sample);
    writeFileSync(join(sample, "package.json"), JSON.stringify({ name: "sample", version: "1.0.0", type: "module", exports: { types: "./index.d.ts", default: "./index.js" } }));
    writeFileSync(join(sample, "index.d.ts"), types);
    writeFileSync(join(sample, "index.js"), "");
    return made;
}
const read = (at, uses, members = []) => describe(at, uses.map(([name, names]) => ({ library: find(name, at), names })), members);
const sample = (types, names, members) => read(installed(types), [["sample", names]], members);

function given(modules, support) {
    const standin = new StandIn();
    describeModules(standin.api, null, supported(modules, support));
    standin.finish();
    return standin;
}
// The omissions as the compiler gets them: name, inputs, reason.
const left = standin => [...standin.omitted.values()].map(({ name, count, inputs, reason }) => [name,
    count === null ? null : Array.from({ length: count }, (_, index) => inputs[index] === undefined ? "?" : inputs[index].type === null ? inputs[index].kinds.join("|")
        : [inputs[index].type, ...inputs[index].values.map(value => JSON.stringify(value))].join(" ")), reason]);
const texts = standin => [...standin.declared.values()].map(row => row.text);

const uses = [["texts", ["Store", "Token", "Settings", "count", "version", "increase", "map", "longest", "later", "split", "show", "read", "sum", "compile", "rule", "check", "none"]],
    ["page", ["Page"]], ["tree", ["grow", "walk", "same", "Node", "Walker"]], ["node:fs", ["readFileSync", "statSync", "existsSync", "readdirSync", "writeFileSync"]]];
const members = ["set", "get", "size", "label", "each", "text", "at", "limit", "accept", "render", "parse", "use", "value", "children", "enter", "isFile", "encoding", "recursive"];
const packages = read(installed(), uses, members);

test("the calls for a module are in the order of its answer", () => {
    const modules = sample('export declare function f(a: "x" | "y", b?: number): string;', ["f"]), standin = given(modules, support), [{ instance, module, native, content, items }] = modules;
    const [one, two] = items.map(item => item.id);
    const facts = id => [["stateRequires", id, "whole", 0, "nothing", null], ["stateThread", id, "program", 0], ["stateText", id, 0, "x"], ["stateText", id, 0, "y"]];
    assert.deepEqual(standin.calls, [["describeModule", instance, module, native, content],
        ["declareItem", one, "f", "f", "export declare function f(a: string): string;"],
        ["declareItem", two, "f", "f", "export declare function f(a: string, b: float64): string;"], ...facts(one), ...facts(two)]);
});

test("everything in an answer is declared or omitted, with either support", () => {
    for (const taken of [support, everything]) {
        const standin = given(packages, taken), base = new Set([...standin.omitted.keys()].map(id => id.replace(/\.\d+$/, "")));
        const there = id => standin.declared.has(id) || base.has(id);
        for (const row of packages) {
            for (const item of row.items) {
                assert.ok(there(item.id), item.text);
                for (const member of item.members ?? []) assert.ok(there(member.id) || base.has(item.id), member.text);
            }
            for (const item of row.omitted) assert.ok(there(item.id) || base.has(item.owner), item.name);
            const { passes } = standin.modules.get(JSON.stringify([row.instance, row.module]));
            for (const { name, id } of row.passes) assert.ok(passes.some(row => row.name === name && row.id === id) || [...standin.omitted.values()].some(row => row.name === name), name);
        }
    }
    const full = given(packages, everything);
    assert.deepEqual(left(full).filter(([, , reason]) => reason.startsWith("not supported yet")), []);
    assert.ok(full.declared.size > 60);
    assert.ok(full.calls.some(([name]) => name === "declareMember") && full.calls.some(([name]) => name === "stateContains") && full.calls.some(([name]) => name === "referTo"));
});

test("what the compiler cannot take today is omitted with what is missing", () => {
    const types = `export declare class Box { size: number }
        export declare function plain(text: string | null): number;
        export declare function make(): Box; export declare function use(box: Box, name: string): void;
        export declare function first<T>(value: T): T;
        export declare function wait(): Promise<void>;
        export declare function sum(list: number[]): number;
        export declare function each(call: (index: number) => void): void;
        export declare function next(): () => string; export declare function after(name: string): () => string;
        export declare class Bag<T> { size: number } export declare function any(): any;
        export interface Need { list: string[]; more?: Need } export declare function need(value: Need): void;
        export interface Mode { kind: "a" | "b"; other?: "c"; name?: string } export declare function mode(value: Mode): void;`;
    const names = ["Box", "plain", "make", "use", "first", "wait", "sum", "each", "next", "after", "Bag", "any", "need", "mode"];
    const standin = given(sample(types, names, ["size", "kind", "other", "name"]), support);
    assert.deepEqual(texts(standin).filter(text => /^export declare function|^export declare class/.test(text)), ["export declare function plain(text: string | null): float64;", "export declare function make(): Box;", "export declare function use(box: Box, name: string): void;", "export declare function first<T>(value: T): T;", "export declare function wait(): Task<void>;",
        "export declare function sum(list: Slice<float64>): float64;", "export declare function each(call: owned<(index: float64) => void>): void;", "export declare function next(): () => string;", "export declare function after(name: owned<string>): () => string;", "export declare function any(): Unknown;", "export declare function mode(value: Mode): void;",
        "export declare class Box implements ImplicitlyCopyable", "export declare class Mode implements ImplicitlyCopyable"]);
    assert.deepEqual(texts(standin).filter(text => !text.startsWith("export")).sort(), ["constructor();", "constructor(kind: string);", "name: string | null;", "readonly kind: string;", "size(): float64;", "size(value: float64): void;"]);
    assert.deepEqual(left(standin).sort(([a], [b]) => a < b ? -1 : 1), [
        ["Bag", null, "not supported yet: type parameters"], ["Need", null, "not supported yet: plain data that is not copied"],
        ["need", ["object"], "not supported yet: Need"], ["other", null, "not supported yet: a list of values for a field"]]);
});

test("the inputs of an omission are types, kinds, never, or unknown", () => {
    const of = inputs => {
        const standin = new StandIn(), row = { instance: "a@1", module: "a", native: "a", content: "1", items: [], refers: [], passes: [], facts: [], links: [] };
        describeModules(standin.api, null, [{ ...row, omitted: [{ id: "i", owner: null, name: "f", inputs, reason: "why" }] }]);
        return [[...standin.omitted.keys()], left(standin).map(([, inputs]) => inputs)];
    };
    const text = { text: "string", kind: "text", values: null }, some = { ...text, values: ["a", "b"] }, number = { text: "float64 | null", kind: "number", values: null };
    const call = { kinds: ["function"], native: "F" }, all = { kinds: ["text", "number", "truth", "list", "function", "object"], native: "any" };
    assert.deepEqual(of(null), [["i"], [null]]);
    assert.deepEqual(of([]), [["i"], [[]]]);
    assert.deepEqual(of([[some], [call, { kinds: ["function", "null"], native: "G" }], [{ kinds: [], native: "symbol" }], [all], [text, all]]),
        [["i"], [['string "a" "b"', "function|null", "never", "?", "?"]]]);
    assert.deepEqual(of([[text, number], [text, call]]), [["i", "i.1", "i.2", "i.3"],
        [["string", "string"], ["string", "function"], ["float64 | null", "string"], ["float64 | null", "function"]]]);
    // A row without a kind adds nothing to one with a type.
    assert.deepEqual(of([[text, { kinds: [], native: "symbol" }]]), [["i"], [["string"]]]);
    // More than 16 omissions become one with kinds.
    assert.deepEqual(of([...Array(5).fill([text, number]), [some]]), [["i"], [[...Array(5).fill("text|number|null"), 'string "a" "b"']]]);
});

test("the stand-in refuses what breaks a rule", () => {
    const { api } = new StandIn();
    api.describeModule(null, "a@1", "a", "a", "1");
    api.omitItem(null, "o", null, "f", 1, "why");
    api.omittedInput(null, "o", 0, "string");
    assert.throws(() => api.omittedKind(null, "o", 0, "text"), /does not fit/);
    assert.throws(() => api.omittedInput(null, "o", 1, "string"), /does not have/);
    assert.throws(() => api.declareItem(null, "o", "f", "f", "export declare function f(): void;"), /used twice/);
    assert.throws(() => api.stateThread(null, "other", "any", 0), /not declared/);
});

test("the names of a program get described modules", async () => {
    const at = installed("export declare function f(): string;"), rows = [["sample", ["f"]], ["none", ["g"]]].map(([specifier, names]) => ({ instance: "project", specifier, names, path: null }));
    const { modules: [{ instance, module }], answers } = await answer(rows, [], at, () => at);
    assert.deepEqual(answers, [{ instance, module }, { reason: "There is no package none in node_modules." }]);
    assert.deepEqual(await answer(rows.slice(1), [], at, () => at), { modules: [], answers: answers.slice(1) });
});

// What the backend gets for a sample, by the names of its functions.
function linked(modules, change = () => {}, loads = () => true) {
    const calls = [], api = { linkFunction: (_, ...row) => calls.push(row), linkValue: (_, ...row) => calls.at(-1).push(row.join(" ")),
        linkStatic: (_, name) => calls.at(-1).push("static " + name), ...Object.fromEntries(["linkObject", "linkField", "linkText", "linkNumber", "linkTruth", "linkNothing"].map(name => [name, (_, ...row) => { calls.push([row[0], name, ...row.slice(1)]); }])) };
    const sites = modules.flatMap(row => row.items.flatMap(item => [...item.members === undefined ? [item] : [], ...(item.members ?? []).filter(member => member.inputs !== undefined)]).map(({ id, name }) => ({ id, instance: row.instance, source: row.module, name })));
    change(sites);
    const findings = linkLibraries(api, null, sites, modules, { loads, contentOf }), names = new Map(sites.map(row => [row.id, row.name]));
    return { calls: calls.map(([id, ...row]) => [names.get(id) ?? id, ...row]), findings: findings.map(text => text.replace(/of \S+/, "of it")) };
}

test("the backend gets each link with its conversions", () => {
    const types = `export declare function f(a: string | null, b?: number): string | undefined;
        export declare function each(call: (item: string | undefined, index: number) => string | boolean): void;
        export declare const version: string;`;
    const { calls, findings } = linked(sample(types, ["f", "each", "version"]));
    assert.deepEqual(findings, []);
    assert.deepEqual(calls.filter(([name]) => name === "f"), [["f", "function", "sample", "named", "f", "null 1", "same 0", "null 1", "text 0"],
        ["f", "function", "sample", "named", "f", "null 1", "same 0", "same 0", "null 1", "text 0"]]);
    assert.deepEqual(calls.find(([name]) => name === "version"), ["version", "read", "sample", "named", "version", "text 0"]);
    const [, , , , , kind] = calls.find(([name]) => name === "each");
    assert.equal(kind, "function 3");
});

test("the backend gets members, plain data and its fixed fields", () => {
    const types = `export declare class Box { constructor(size: number); static of(list: string[]): Box; size: number; wait(): Promise<Uint8Array>; }
        export interface Mode { name: string; more?: boolean; one: 1; yes: true; text: "t"; none: null } export declare function use(mode: Mode, box: Box, ...list: string[]): void;
        export declare function run(call: (...list: string[]) => void): void;`;
    const { calls, findings } = linked(sample(types, ["Box", "use", "run"], ["of", "size", "wait", "more"])), rows = name => calls.filter(row => row[0] === name).map(row => row.slice(1));
    assert.deepEqual(findings, []);
    assert.ok(rows("constructor").some(row => row.join() === "new,sample,named,Box,same 0,same 0") && rows("constructor").some(row => row.join() === "make,,object,Mode"));
    assert.deepEqual(rows("of"), [["function", "sample", "named", "Box", "static of", "list 1", "same 0", "same 0"]]);
    assert.deepEqual(rows("size"), [["read", "", "object", "size", "same 0"], ["write", "", "object", "size", "same 0", "same 0"]]);
    assert.deepEqual(rows("wait"), [["function", "", "object", "wait", "task 1", "bytes 0"]]);
    assert.deepEqual(rows("use")[0], ["function", "sample", "named", "use", "data 0", "same 0", "same 0"]);
    assert.deepEqual(rows("run"), [["function", "sample", "named", "run", "rest 2", "list 1", "text 0", "same 0", "same 0"]]);
    const at = calls.findIndex(row => row[1] === "linkObject");
    assert.deepEqual(calls.slice(at + 1), [["name", "linkField", false, "same 0"], ["more", "linkField", true, "same 0"], ["one", "linkNumber", 1], ["yes", "linkTruth", true], ["text", "linkText", "t"], ["none", "linkNothing"]]);
});

test("functions of files get no link, and a repeated link is left to the backend", () => {
    const modules = sample("export declare function f(): string;", ["f"]);
    assert.deepEqual(linked(modules, sites => { sites[0].instance = "project"; }).calls, []);
    assert.deepEqual(linked(modules, sites => { sites[0].id = "other"; }), { calls: [], findings: [] });
    assert.equal(linked(modules.map(row => ({ ...row, links: [...row.links, ...row.links] }))).calls.length, 2);
});

test("a library in another state or in another copy is refused", async () => {
    const at = installed("export declare function f(): string;"), modules = read(at, [["sample", ["f"]]]);
    assert.deepEqual(linked(modules, undefined, await loader(at)).findings, []);
    assert.deepEqual(linked(modules, undefined, await loader(installed())), { calls: [], findings: ["JS_PROVIDER f of it is in a copy of sample that the output cannot load"] });
    writeFileSync(join(at, "node_modules/sample/index.d.ts"), "export declare function f(): number;");
    assert.deepEqual(linked(modules), { calls: [], findings: ["JS_PROVIDER f of it is described from another state of the library"] });
});

test("two packages of a program can ask for the same names", () => {
    const at = installed("export declare function one(): void;\nexport declare function two(): void;\n");
    const [{ items, libraries }] = read(at, [["sample", ["one"]], ["sample", ["one", "two"]]]);
    assert.deepEqual(items.map(item => item.name), ["one", "two"]);
    assert.equal(libraries.length, 2);
});
