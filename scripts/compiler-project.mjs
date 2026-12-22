import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe } from "../cli/project.js";
import { checkReport } from "../cli/report.js";
import { targetSources } from "./target-sources.mjs";

const instance = "@tsonic/javascript";

// The exported frontend: { sources, roots, modules } with the modules of its external functions.
async function inventory(input) {
    const spec = JSON.parse(await readFile(join(input, "project.json"), "utf8"));
    if (JSON.stringify(spec.sources) !== JSON.stringify(spec.roots) || spec.prelude !== false || spec.packageInstance !== "@tsonic/host") {
        throw new Error("Invalid portable inventory");
    }
    return spec;
}

// The compiler as a project. Every file is a root, so all bodies are checked. `combined` adds the files of this repository.
export async function compilerProject(api, input, combined) {
    const spec = await inventory(input), host = spec.packageInstance;
    const contracts = new Map(spec.modules.map(row => [row.source, row]));
    if (contracts.size !== spec.modules.length) throw new Error("Duplicate platform declaration");
    const modules = [], mappings = [];
    const add = (owner, path, bytes, contract) => modules.push({ instance: owner, module: path, path, bytes, contract });
    for (const path of spec.sources) {
        if (!/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.ts$/.test(path)) throw new Error("Invalid portable root " + path);
        add(host, path, await readFile(join(input, "src", path)), contracts.get(path) ?? null);
        contracts.delete(path);
    }
    if (contracts.size !== 0) throw new Error("Incomplete platform declarations");
    if (combined) {
        await targetSources((path, bytes, contract) => add(instance, path, bytes, contract),
            (specifier, path) => mappings.push([instance, specifier, host, path]));
    }
    const project = describe(api, { application: false, prelude: false, diagnostics: 10000, modules,
        roots: modules.map(row => [row.instance, row.module]), mappings });
    return { project, declarations: spec.modules, interfaces: combined ? [[host, "index.ts"], [instance, "src/index.ts"]] : [[host, "index.ts"]] };
}

// Checks the compiler with `api`, a compiler of any generation, and emits it if there is a destination.
export async function compile(api, input, combined, runtime, destination) {
    const { project, declarations, interfaces } = await compilerProject(api, input, combined);
    const check = api.checkSource(project);
    if (check.program === null) {
        for (const line of checkReport(check)) console.error(line);
        process.exitCode = 1;
        return;
    }
    console.log("Accepted", api.programModules(check.program).length, "modules", api.programEntries(check.program).length, "entries");
    if (destination === undefined) return;
    const { generate } = await import("./generate.mjs");
    await generate(api, check.program, { declarations, interfaces }, runtime, destination);
}
