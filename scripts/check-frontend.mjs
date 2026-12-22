// Re-admit the same compiler in a fresh process using only emitted entries.
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const combined = process.argv[4] === "--target";
if (process.argv.length !== (combined ? 5 : 4)) throw new Error("Usage: node scripts/check-frontend.mjs INPUT EMITTED [--target]");
const input = resolve(process.argv[2]);
const directory = resolve(process.argv[3]);
const spec = JSON.parse(await readFile(join(input, "project.json"), "utf8"));
const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
const api = Object.create(null);
for (const { module, name, parameters, result } of manifest.entries) {
    if (!/^module[0-9]+\.mjs$/.test(module) || result !== "Direct" || parameters.some(p => p !== "Direct")) {
        throw new Error("Unexpected compiler entry convention " + name);
    }
    const unit = await import(pathToFileURL(join(directory, module)));
    api[name] = unit[name];
}
function key(name) { return api.moduleKey(spec.packageInstance, name); }
function parameter(p) {
    return api.parameter(p.normalWrite, p.failureWrite, p.retained, p.callback, p.condition, p.obligation);
}
function operation(op) {
    return api.operation(op.start, op.parameters.map(parameter), op.failure, op.affinity, op.reentrant, op.obligation);
}
const contracts = new Map();
for (const item of spec.modules) {
    contracts.set(item.source, api.contract(key(item.source), item.revision, item.text, item.operations.map(operation)));
}
const inputs = [];
for (const path of spec.sources) {
    if (!/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.ts$/.test(path)) throw new Error("Invalid source path");
    inputs.push(api.source(key(path), path, await readFile(join(input, "src", path)), contracts.get(path) ?? null));
}
const instance = "@tsonic/javascript";
const bridge = api.moduleKey(instance, "compiler/input.ts");
inputs.push(api.source(bridge, "compiler/input.ts", await readFile(new URL("../compiler/input.ts", import.meta.url)), null));
const mappings = [api.mapModule(instance, spec.packageInstance, key("index.ts"))];
const roots = [...spec.roots.map(key), bridge];
if (combined) {
    const { targetSources } = await import("./target-sources.mjs");
    await targetSources((path, bytes, contract) => {
        const id = api.moduleKey(instance, path);
        roots.push(id);
        const external = contract === undefined ? null : api.contract(id, contract.revision, contract.text, contract.operations.map(operation));
        inputs.push(api.source(id, path, bytes, external));
    }, (name, path) => mappings.push(api.mapModule(instance, name, key(path))));
}
const limits = api.projectLimits(4096, 67108864, 4000000, 10000, 512, 500000000, 100000, 10000000, 256, 33554432);
const project = api.library(roots, inputs, mappings, limits, spec.prelude);
const result = api.checkSource(project);
const kind = api.outcomeKind(result);
if (kind === "Accepted") {
    console.log(kind, api.moduleCount(result), "modules", api.declarationCount(result), "declarations", api.entryCount(result), "entries");
} else {
    process.exitCode = 1;
    if (kind === "Invalid") console.error(kind, api.inputIssue(result));
    else if (kind === "Limited") console.error(kind, api.limitDimension(result));
    else for (let i = 0; i < api.diagnosticCount(result); i++) {
        console.error(api.diagnosticPath(result, i), api.diagnosticLine(result, i) + 1, api.diagnosticColumn(result, i) + 1, api.diagnosticCode(result, i));
    }
}
