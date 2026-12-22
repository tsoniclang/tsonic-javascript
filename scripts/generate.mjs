import { identity, platformFiles } from "./platform-files.mjs";
import { publish } from "../dist/publish.js";

export async function generate(api, result, spec, declarations, entries, bridges, target, { directory, evidence }, destination) {
    const reviewed = identity(spec.modules);
    const files = await platformFiles(directory, false);
    if (evidence.inert !== true || evidence.profile !== "Node" || evidence.node !== process.version ||
        evidence.platform !== process.platform || evidence.arch !== process.arch ||
        evidence.artifact !== reviewed.artifact || evidence.dependencyClosure !== reviewed.dependencyClosure ||
        evidence.importOnlyRun !== [process.version, process.platform, process.arch, reviewed.dependencyClosure].join("/")) {
        throw new Error("Missing matching Node provider verification");
    }
    const program = api.checkedProgram(result);
    const loading = api.nodeEvidence(evidence.artifact, evidence.dependencyClosure, evidence.importOnlyRun);
    const bindings = [];
    const remaining = new Set(Object.keys(evidence.symbols));
    for (let i = 0; i < declarations; i++) {
        const provider = api.nodeProvider(program, i, loading);
        if (provider === null) continue;
        const name = provider.binding.symbol;
        if (!remaining.delete(name)) throw new Error("Unknown or duplicate platform operation " + name);
        if (evidence.symbols[name] !== provider.arity) throw new Error("Wrong Node calling convention for " + name);
        bindings.push(provider.binding);
    }
    if (target === null) for (const name of ["concat", "decimal", "binaryDigits", "integerDigits"]) remaining.delete(name);
    if (remaining.size) throw new Error("Unexpected platform exports " + [...remaining].join(", "));
    const selections = [api.compilerSelection(program, spec.roots.indexOf("index.ts"), "checkSource")];
    if (target !== null) selections.push(api.compilerSelection(program, target, "emitJavaScript"));
    const selected = [];
    for (let i = 0; i < entries; i++) {
        for (const root of bridges) {
            const ref = api.publicEntry(program, i, root);
            if (ref !== null) selected.push(ref);
        }
    }
    const options = api.nodeOptions(selected, bindings, selections);
    const emission = api.emitJavaScript(program, options);
    if (emission.diagnostic !== null) {
        const {code, message} = emission.diagnostic;
        const site = api.diagnosticSite(emission.diagnostic);
        const where = site === null ? "" : " " + site.source + "@" + site.start;
        throw new Error(code + " " + message + where);
    }
    await publish(destination, emission.project, false, binding => api.bindingSite(program, binding), files);
    console.log("Emitted", emission.project.files.length, "modules", emission.project.bindings.length, "required bindings");
}
