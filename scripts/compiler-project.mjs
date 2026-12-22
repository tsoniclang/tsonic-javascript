import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { targetSources } from "./target-sources.mjs";

// Build the same source project through the seed and emitted public interfaces.
export async function compile(api, input, combined, runtime, destination) {
    const spec = JSON.parse(await readFile(join(input, "project.json"), "utf8"));
    if (spec.sources.length > 4096 || spec.sources.length !== spec.roots.length ||
        spec.prelude !== false || spec.packageInstance !== "@tsonic/host") throw new Error("Invalid portable inventory");
    const instance = "@tsonic/javascript";
    const key = path => api.moduleKey(spec.packageInstance, path);
    const contracts = new Map(spec.modules.map(row => [row.source, row]));
    if (contracts.size !== spec.modules.length) throw new Error("Duplicate platform declaration");
    const inputs = [];
    const roots = [];
    const mappings = [api.mapModule(instance, spec.packageInstance, key("index.ts"))];
    function parameter(p) {
        return api.parameter(p.normalWrite, p.failureWrite, p.retained, p.callback, p.condition, p.obligation);
    }
    function operation(op) {
        return api.operation(op.start, op.parameters.map(parameter), op.failure, op.affinity, op.reentrant, op.obligation);
    }
    function add(id, path, bytes, declaration) {
        const external = declaration === undefined ? null :
            api.contract(id, declaration.revision, declaration.text, declaration.operations.map(operation));
        roots.push(id);
        inputs.push(api.source(id, path, bytes, external));
    }
    for (const path of spec.sources) {
        if (typeof path !== "string" || !/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.ts$/.test(path)
            || path !== spec.roots[inputs.length]) throw new Error("Invalid portable root " + path);
        add(key(path), path, await readFile(join(input, "src", path)), contracts.get(path));
        contracts.delete(path);
    }
    if (contracts.size !== 0) throw new Error("Incomplete platform declarations");
    const bridges = [];
    let target = null;
    function addTarget(path, bytes, declaration) {
        if (path === "compiler/input.ts" || path === "src/compiler.ts") bridges.push(roots.length);
        if (path === "src/index.ts") target = roots.length;
        add(api.moduleKey(instance, path), path, bytes, declaration);
    }
    addTarget("compiler/input.ts", await readFile(new URL("../compiler/input.ts", import.meta.url)));
    addTarget("compiler/core.ts", new TextEncoder().encode(
        'export type { owned, uint32, uint64 } from "tsonic/core";\nexport { move } from "tsonic/core";\n'));
    if (combined) await targetSources(addTarget, (name, path) => mappings.push(api.mapModule(instance, name, key(path))));
    const limits = api.projectLimits(4096, 67108864, 4000000, 10000, 512, 500000000, 100000, 10000000, 256, 33554432);
    const project = api.library(roots, inputs, mappings, limits, spec.prelude);
    const result = api.checkSource(project);
    const kind = api.outcomeKind(result);
    if (kind !== "Accepted") {
        process.exitCode = 1;
        if (kind === "Invalid") console.error(kind, api.inputIssue(result));
        else if (kind === "Limited") console.error(kind, api.limitDimension(result));
        else for (let i = 0; i < api.diagnosticCount(result); i++) {
            console.error(api.diagnosticPath(result, i), api.diagnosticLine(result, i) + 1, api.diagnosticColumn(result, i) + 1, api.diagnosticCode(result, i));
        }
        return;
    }
    const declarations = api.declarationCount(result);
    const entries = api.entryCount(result);
    console.log(kind, api.moduleCount(result), "modules", declarations, "declarations", entries, "entries");
    if (destination === undefined) return;
    const { generate } = await import("./generate.mjs");
    await generate(api, result, spec, declarations, entries, bridges, target, runtime, destination);
}
