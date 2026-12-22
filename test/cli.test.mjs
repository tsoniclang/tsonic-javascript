import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { contracts, pair, providers } from "../cli/manifests.js";
import { publish } from "../cli/publish.js";
import { load, Project } from "./project/build.mjs";

const source = resolve("src/runtime");
let folder;
before(async () => {
    await load();
    await mkdir(".temp", { recursive: true });
    folder = await mkdtemp(resolve(".temp/cli-"));
});

// A library whose function adds its input to itself, and calls an external function.
function program() {
    const project = new Project(), main = project.module("main.ts"), events = project.module("events.ts");
    project.external(events, "unused", { start: 0 });
    const run = project.external(events, "run", { start: 40 });
    project.publish(main, "go", project.function(main, "go", code => {
        const it = code.input(project.number);
        code.external(run);
        code.double(it);
    }));
    return { project, run };
}
const evidence = { artifact: "a", dependencyClosure: "c", importOnlyRun: "r", inert: true, profile: "Node" };
const binding = { source: "events.ts", start: 40, revision: "1", specifier: "../provider.mjs", symbol: "run", convention: "Values", evidence };
const operation = { start: 0, parameters: [], failure: "Never", affinity: "Independent", reentrant: false, obligation: null };
const contract = { source: "events.ts", revision: "1", text: "…", operations: [operation, { ...operation, start: 40 }] };
let files = 0;
async function stored(value) {
    const path = join(folder, "input" + (files += 1) + ".json");
    await writeFile(path, typeof value === "string" ? value : JSON.stringify(value));
    return path;
}
const key = path => path;

test("a published project has its files, its runtime and its manifest", async () => {
    const { project, run } = program();
    project.bind(run);
    const output = project.done(), out = join(folder, "out");
    await writeFile(join(folder, "provider.mjs"), "export function run() {}\n");
    assert.deepEqual(await publish(out, output, { source }), [join(out, "module0.mjs")]);
    assert.deepEqual((await readdir(out)).sort(), ["manifest.json", "module0.mjs", "runtime"]);
    assert.deepEqual(await readdir(join(out, "runtime")), ["fault.mjs"]);
    assert.deepEqual(JSON.parse(await readFile(join(out, "manifest.json"), "utf8")), {
        profile: "Node", launcher: null, entries: [{ module: "module0.mjs", name: "go", parameters: ["Direct"], result: "Direct" }],
        bindings: [binding],
    });
    const { go } = await import(pathToFileURL(join(out, "module0.mjs")));
    go(1);
    assert.throws(() => go(0x7fffffff), { name: "RangeError" });
    await assert.rejects(publish(out, output, { source }), /Output path already exists/);
});

test("a project that cannot be written leaves nothing behind", async () => {
    const project = { files: [{ path: "module0.mjs", text: "" }], runtime: ["missing.mjs"], profile: "Node", launcher: null, exports: [], bindings: [] };
    const out = join(folder, "partial", "out");
    await assert.rejects(publish(out, project, { source }), { code: "ENOENT" });
    assert.deepEqual(await readdir(join(folder, "partial")), []);
    for (const wrong of [{ files: [{ path: "../a.mjs", text: "" }] }, { files: [...project.files, ...project.files] }, { runtime: ["../a.mjs"] },
        { runtime: ["fault.mjs", "fault.mjs"] }]) {
        await assert.rejects(publish(out, { ...project, runtime: [], ...wrong }, { source }), /Invalid or duplicate output path/);
    }
    await assert.rejects(publish(out, { ...project, runtime: [] }, { source, extra: new Map([["platform/../a.js", ""]]) }), /Invalid or duplicate/);
    assert.equal(existsSync(out), false);
});

test("providers are paired with the external functions that the program reaches", async () => {
    const sites = program().project.externals();
    assert.deepEqual(sites.map(({ source, start, name }) => ({ source, start, name })),
        [{ source: "events.ts", start: 0, name: "unused" }, { source: "events.ts", start: 40, name: "run" }]);
    const known = await contracts(await stored({ modules: [contract] }), key, 10000);
    const rows = await providers(await stored({ bindings: [binding, { ...binding, start: 0 }] }), key, 10000);
    assert.deepEqual(pair(rows, sites, known).map(row => row.external), [1, 0]);
    assert.deepEqual(rows[0].evidence, { artifact: "a", dependencyClosure: "c", importOnlyRun: "r", inert: true, worker: false });
    // The program does not reach the first one.
    assert.deepEqual(pair(rows, sites.slice(1), known).map(row => row.external), [0]);
    assert.throws(() => pair([rows[0], rows[0]], sites, known), /Unknown or repeated external declaration events.ts@40/);
    assert.throws(() => pair([{ ...rows[0], start: 41 }], sites, known), /Unknown or repeated external declaration events.ts@41/);
    assert.throws(() => pair(rows, sites, new Map()), /Unknown or repeated/);
});

test("a manifest with a wrong field is refused", async () => {
    const wrong = async (read, value, message) => assert.rejects(read(await stored(value), key, 10000), message);
    await wrong(contracts, {}, /Missing manifest field modules/);
    await wrong(contracts, { modules: {} }, /Expected a list for modules/);
    await wrong(contracts, { modules: [contract, contract] }, /Duplicate contract module events.ts/);
    await wrong(contracts, { modules: [{ ...contract, text: 1 }] }, /Expected text for text/);
    for (const start of [-1, 0.5, 2 ** 32, "0"]) {
        await wrong(contracts, { modules: [{ ...contract, operations: [{ ...operation, start }] }] }, /Expected a zero-based UTF-16 start position/);
    }
    await wrong(contracts, { modules: [{ ...contract, operations: [{ ...operation, failure: "Maybe" }] }] }, /Invalid failure in manifest/);
    await wrong(providers, { bindings: [{ ...binding, evidence: { ...evidence, inert: "yes" } }] }, /Expected boolean for inert/);
    await wrong(providers, { bindings: [{ ...binding, evidence: { ...evidence, profile: "Browser" } }] }, /Invalid profile in manifest/);
    await wrong(providers, "{", SyntaxError);
    await assert.rejects(contracts(await stored({ modules: [contract] }), key, 10), /Invalid or oversized manifest/);
});

test("the declarations have the functions of the package, with the same inputs", async () => {
    const functions = text => [...text.matchAll(/^export function (\w+)\(([^)]*)\)/gm)]
        .map(([, name, inputs]) => [name, inputs.split(",").map(input => input.trim().split(":")[0])]);
    const [types, code] = await Promise.all(["compiler/target.d.ts", "src/index.ts"].map(path => readFile(path, "utf8")));
    assert.deepEqual(functions(types), functions(code));
    assert.ok(functions(code).length > 5);
});

test("the results have the fields that the declarations name", async () => {
    const types = await readFile("compiler/target.d.ts", "utf8");
    const fields = name => [...types.match(new RegExp("interface " + name + " \\{([^}]*)\\}"))[1].matchAll(/readonly (\w+):/g)].map(([, field]) => field);
    const { project, run } = program();
    project.bind(run);
    const output = project.done();
    assert.deepEqual(Object.keys(output), fields("JavaScriptProject"));
    assert.deepEqual(Object.keys(output.files[0]), fields("JavaScriptFile"));
    assert.deepEqual(Object.keys(output.exports[0]), fields("JavaScriptExport"));
    assert.deepEqual(Object.keys(output.bindings[0]), fields("JavaScriptBinding"));
    assert.deepEqual(Object.keys(output.bindings[0].evidence), fields("BindingEvidence"));
    assert.deepEqual(Object.keys(program().project.externals()[0]), fields("ExternalSite"));
    const { diagnostic } = program().project.emit();
    assert.deepEqual([diagnostic.code, Object.keys(diagnostic.site)], ["JS_PROVIDER", ["source", "start"]]);
});
