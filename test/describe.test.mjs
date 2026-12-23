import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { collect } from "../cli/collect.js";
import { describeModules } from "../cli/describe.js";
import { Links } from "../cli/links.js";
import { answer, loader } from "../cli/npm.js";
import { support, supported } from "../cli/support.js";
import { describe, find } from "../libraries/describe.mjs";
import { StandIn } from "./support/standin.mjs";

// These tests use a stand-in for the functions that take descriptions. They do not run the compiler with a description.

mkdirSync(".temp", { recursive: true });
const today = { ...support, descriptions: true };
const everything = { descriptions: true, members: true, generics: true,
    names: [...support.names, "Slice", "uint8", "Unknown", "Task", "Error", "ImplicitlyCopyable", "[]"] };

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
    const modules = sample('export declare function f(a: "x" | "y", b?: number): string;', ["f"]), standin = given(modules, today), [{ instance, module, native, content, items }] = modules;
    const [one, two] = items.map(item => item.id);
    const facts = id => [["stateRequires", id, "whole", 0, "nothing", null], ["stateThread", id, "program", 0], ["stateText", id, 0, "x"], ["stateText", id, 0, "y"]];
    assert.deepEqual(standin.calls, [["describeModule", instance, module, native, content],
        ["declareItem", one, "f", "f", "export declare function f(a: string): string;"],
        ["declareItem", two, "f", "f", "export declare function f(a: string, b: float64): string;"], ...facts(one), ...facts(two)]);
});

test("everything in an answer is declared or omitted, with either support", () => {
    for (const support of [today, everything]) {
        const standin = given(packages, support), base = new Set([...standin.omitted.keys()].map(id => id.replace(/\.\d+$/, "")));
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
        export declare function each(call: (index: number) => void): void;`;
    const standin = given(sample(types, ["Box", "plain", "make", "use", "first", "wait", "sum", "each"], ["size"]), today);
    assert.deepEqual(texts(standin), ["export declare function plain(text: string | null): float64;", "export declare function each(call: owned<(index: float64) => void>): void;"]);
    assert.deepEqual(left(standin).sort(([a], [b]) => a < b ? -1 : 1), [
        ["Box", null, "not supported yet: classes"], ["first", ["?"], "not supported yet: type parameters"], ["make", [], "not supported yet: Box"],
        ["sum", ["list"], "not supported yet: Slice"], ["use", ["object", "string"], "not supported yet: Box"], ["wait", [], "not supported yet: Task"]]);
    assert.equal(standin.calls.some(([name]) => ["declareMember", "referTo", "stateContains"].includes(name)), false);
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

test("the names of a program get described modules, and the reader is not used while the compiler cannot take them", async () => {
    const at = installed("export declare function f(): string;"), rows = [["sample", ["f"]], ["none", ["g"]]].map(([specifier, names]) => ({ instance: "project", specifier, names, path: null }));
    const off = await answer(rows, [], at, () => at, support);
    assert.deepEqual([off.modules, off.answers], [[], [{ reason: "The compiler cannot use sample 1.0.0 yet, because it has no Tsonic source." }, { reason: "There is no package none in node_modules." }]]);
    const standin = new StandIn(), answers = [];
    const source = 'import { f } from "sample";\nimport { g } from "none";\nexport function main(): void {}\n';
    const { described } = await collect({ ...api, ...standin.api,
        // The compiler does not know the module, so the name is answered with a reason there.
        mapModule(project, instance, specifier, ...found) { answers.push([specifier, ...found]); api.answerUnknown(project, instance, specifier, "described"); },
    }, { application: true, prelude: true, diagnostics: 20, roots: [{ instance: "project", module: "main.ts", path: "main.ts", bytes: new TextEncoder().encode(source), restricted: false, contract: null }] }, {
        source: () => null, library: () => null, others: (rows, members) => answer(rows, members, at, () => at, today),
    });
    assert.deepEqual(answers, [["sample", described[0].instance, described[0].module]]);
    assert.deepEqual(texts(standin), ["export declare function f(): string;"]);
});

test("the links are compared with the functions of the program", async () => {
    const types = `export declare class Box { constructor(size: number); size: number; open(name: string): void }
        export declare function use(options: { size: number }): Box; export declare function f(a: string): void;`;
    const at = installed(types), modules = read(at, [["sample", ["Box", "use", "f"]]], ["size", "open"]), links = new Links(modules), loads = await loader(at);
    const sites = modules.flatMap(row => row.items.flatMap(item => (item.members ?? [item]).filter(one => one.inputs !== undefined).map(one => {
        // A method, a reading and a writing have their object as an input.
        const self = item.members !== undefined && one.name !== "constructor" && !one.text.startsWith("static ") ? 1 : 0;
        return { id: one.id, instance: row.instance, source: row.module, content: row.content, start: 0, name: one.name, locations: false, arity: one.inputs.length + self };
    })));
    const good = links.compare(sites, loads);
    assert.deepEqual(good.findings, []);
    assert.deepEqual(good.uses.map(({ external, link }) => [sites[external].name, link.form]).sort(), [["constructor", "make"], ["constructor", "new"], ["f", "function"],
        ["open", "method"], ["size", "read"], ["size", "write"], ["use", "function"]]);
    const f = sites.find(row => row.name === "f"), finding = (change, table = links, load = loads) => {
        const { uses, findings } = table.compare([{ ...f, ...change }], load);
        assert.equal(uses.length, 0);
        return findings.map(text => text.replace("JS_PROVIDER f of " + f.instance + " ", ""));
    };
    assert.deepEqual(finding({ id: "other" }), ["has no link"]);
    assert.deepEqual(finding({}, new Links(modules.map(row => ({ ...row, links: [...row.links, ...row.links] })))), ["has two links"]);
    assert.deepEqual(finding({ content: "old" }), ["has a link for another state of the library"]);
    for (const change of [{ arity: 2 }, { locations: true }]) assert.deepEqual(finding(change), ["has a link that does not fit its inputs"]);
    assert.deepEqual(finding({}, links, await loader(installed(types))), ["is in a copy of sample that the output cannot load"]);
    // A function of a file has a contract and a provider.
    assert.deepEqual(links.compare([{ ...f, instance: "project", source: "main.ts" }], loads), { uses: [], findings: [] });
});
