import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { collect } from "../cli/collect.js";
import { checkReport } from "../cli/report.js";
import { targetSources } from "./target-sources.mjs";

const instance = "@tsonic/javascript";

// The exported frontend: { sources, roots, modules }. The modules are those of its functions without a body, with their
// text and rules.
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
    const declared = new Map(spec.modules.map(row => [row.source, row]));
    if (declared.size !== spec.modules.length) throw new Error("Duplicate platform declaration");
    const roots = [], mappings = new Map();
    const add = (owner, path, bytes, named) => roots.push({ instance: owner, module: path, path, bytes, restricted: false, named });
    for (const path of spec.sources) {
        if (!/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.ts$/.test(path)) throw new Error("Invalid portable root " + path);
        add(host, path, await readFile(join(input, "src", path)), declared.get(path) ?? null);
        declared.delete(path);
    }
    if (declared.size !== 0) throw new Error("Incomplete platform declarations");
    if (combined) {
        await targetSources((path, bytes, named) => add(instance, path, bytes, named),
            (specifier, path) => mappings.set(specifier, { instance: host, module: path }));
    }
    // Every file is a root, so the only questions are the names `@folder/name` of the frontend.
    const { project } = await collect(api, { application: false, prelude: false, diagnostics: 10000, roots }, {
        source: () => null,
        library: (owner, specifier) => owner === instance && mappings.has(specifier) ? { sources: [mappings.get(specifier)] } : null,
        others: rows => ({ modules: [], answers: rows.map(row => ({ reason: "The compiler has no file " + row.specifier + "." })) }),
    });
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
