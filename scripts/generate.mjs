import { fileURLToPath } from "node:url";
import { bind, position } from "../cli/project.js";
import { publish } from "../cli/publish.js";
import { emissionReport } from "../cli/report.js";
import { identity, platformFiles } from "./platform-files.mjs";
import { formats } from "./target-sources.mjs";

function verify(evidence, reviewed) {
    if (evidence.inert !== true || evidence.profile !== "Node" || evidence.node !== process.version ||
        evidence.platform !== process.platform || evidence.arch !== process.arch ||
        evidence.artifact !== reviewed.artifact || evidence.dependencyClosure !== reviewed.dependencyClosure ||
        evidence.importOnlyRun !== [process.version, process.platform, process.arch, reviewed.dependencyClosure].join("/")) {
        throw new Error("Missing matching Node provider verification");
    }
}

// Every external function of the program gets the function of the platform with its name, and no function is left over.
function bindPlatform(api, options, program, declarations, evidence) {
    const revisions = new Map(declarations.map(row => [row.source, row.revision]));
    const unused = new Set(Object.keys(evidence.symbols));
    for (const [external, { source, name, locations, arity }] of api.externals(program).entries()) {
        if (!unused.delete(name)) throw new Error("Unknown or duplicate platform operation " + name);
        if (evidence.symbols[name] !== arity) throw new Error("Wrong Node calling convention for " + name);
        bind(api, options, external, { revision: revisions.get(source), specifier: "./platform.mjs", symbol: name, locations,
            evidence: { ...evidence, worker: false } });
    }
    return unused;
}

// Emits the compiler with its platform. `declarations` are the modules with external functions, and `interfaces` are the
// modules whose exported functions JavaScript calls.
export async function generate(api, program, { declarations, interfaces }, { directory, evidence }, destination) {
    const reviewed = identity(declarations);
    const files = await platformFiles(directory);
    verify(evidence, reviewed);
    const options = api.createOptions(false);
    const roots = interfaces.map(([instance, module]) => position(api, program, instance, module));
    for (const [entry, { root }] of api.programEntries(program).entries()) if (roots.includes(root)) api.selectEntry(options, entry);
    const text = formats();
    const unused = bindPlatform(api, options, program, [...declarations, text], evidence);
    // The frontend alone does not use the functions on text.
    if (interfaces.length === 1) for (const [, name] of text.text.matchAll(/function (\w+)/g)) unused.delete(name);
    if (unused.size !== 0) throw new Error("Unexpected platform exports " + [...unused].join(", "));
    const { project, diagnostic } = api.emitJavaScript(program, options);
    if (diagnostic !== null) throw new Error(emissionReport(diagnostic));
    await publish(destination, project, { source: fileURLToPath(new URL("../src/runtime/", import.meta.url)), extra: files });
    console.log("Emitted", project.files.length, "modules", project.bindings.length, "required bindings");
}
