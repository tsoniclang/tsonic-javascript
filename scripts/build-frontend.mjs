import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Accepted, checkSource, EvaluationLimits, ModuleKey, ModuleMapping, ProjectLimits,
    ProjectRoot, SourceInput, SourceProject } from "@tsonic/host";
import { emitJavaScript, JavaScriptBinding, JavaScriptSelection, LoadingEvidence, NodeESM } from "@tsonic/javascript";
import { contractModules } from "../dist/manifests.js";
import { publish } from "../dist/publish.js";
import { identity, platformFiles } from "./platform-files.mjs";

if (process.argv.length !== 5) throw new Error("Usage: node scripts/build-frontend.mjs INPUT RUNTIME NEW_OUTPUT");
const source = resolve(process.argv[2]);
const directory = resolve(process.argv[3]);
const spec = JSON.parse(await readFile(join(source, "project.json"), "utf8"));
const evidence = JSON.parse(await readFile(join(directory, "evidence.json"), "utf8"));
const reviewed = identity(spec.modules);
const files = await platformFiles(directory, false);
if (!evidence.inert || evidence.profile !== "Node" || evidence.node !== process.version ||
    evidence.platform !== process.platform || evidence.arch !== process.arch ||
    evidence.artifact !== reviewed.artifact || evidence.dependencyClosure !== reviewed.dependencyClosure ||
    evidence.importOnlyRun !== [process.version, process.platform, process.arch, reviewed.dependencyClosure].join("/")) {
    throw new Error("Missing matching Node provider verification");
}
const loading = new LoadingEvidence(evidence.artifact, evidence.dependencyClosure, evidence.importOnlyRun, true);
const limits = new ProjectLimits(4096, 67108864, 4000000, 200, 512, 500000000, 100000,
    new EvaluationLimits(10000000, 256, 33554432));
function key(name) {
    if (typeof name !== "string" || !/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.ts$/.test(name)) throw new Error("Invalid module " + name);
    return new ModuleKey(spec.packageInstance, name);
}
const contracts = contractModules(spec.modules, key);
const inputs = [];
if (spec.sources.length > limits.modules() || spec.sources.length !== spec.roots.length ||
    spec.prelude !== false || spec.packageInstance !== "@tsonic/host") throw new Error("Invalid portable inventory");
for (const path of spec.sources) {
    const module = key(path);
    if (path !== spec.roots[inputs.length]) throw new Error("Missing portable root " + path);
    const bytes = await readFile(join(source, "src", path));
    inputs.push(new SourceInput(module, path, path, bytes, contracts.get(path) ?? null));
    contracts.delete(path);
}
if (contracts.size !== 0) throw new Error("Incomplete platform declarations");
const bridge = new ModuleKey("@tsonic/javascript", "compiler/input.ts");
const mappings = [new ModuleMapping(bridge.packageInstance(), spec.packageInstance, key("index.ts"))];
inputs.push(new SourceInput(bridge, bridge.module(), bridge.module(), await readFile(new URL("../compiler/input.ts", import.meta.url))));
const result = checkSource(new SourceProject(ProjectRoot.library([...spec.roots.map(key), bridge]), inputs, mappings, limits, false));
if (result.kind() !== Accepted) {
    if (result.kind() === "Rejected") {
        const issues = result.diagnostics();
        for (let i = 0; i < Math.min(issues.count(), 14); i++) {
            const d = issues.at(i);
            console.error(d.code(), d.diagnosticPath(), d.line() + 1, d.column() + 1, d.expected(), d.actual());
        }
    }
    throw new Error("Frontend source " + result.kind());
}
const program = result.program();
const declarations = program.declarations();
const bindings = [];
const remaining = new Set(Object.keys(evidence.symbols));
for (let i = 0; i < declarations.count(); i++) {
    const ref = declarations.at(i);
    const declaration = program.declaration(ref).value();
    const contract = declaration.external();
    if (contract === null) continue;
    const name = declaration.name();
    if (!remaining.delete(name)) throw new Error("Unknown or duplicate platform operation " + name);
    const signature = program.type(declaration.declaredType()).value();
    let extra = signature.resultAccess() === "Mut" ? 1 : 0;
    for (let slot = 0; slot < signature.parameterCount(); slot++) {
        if (signature.parameterAccess(slot) === "MutArgument") extra++;
    }
    const arity = signature.parameterCount() + extra;
    if (evidence.symbols[name] !== arity) throw new Error("Wrong Node calling convention for " + name);
    bindings.push(new JavaScriptBinding(ref, contract.revision(), "./platform.mjs", name, loading, extra ? "Locations" : "Values"));
}
if (remaining.size) throw new Error("Unexpected platform exports " + [...remaining].join(", "));
const root = program.root().libraryModule(spec.roots.indexOf("index.ts"));
console.log("Checked", program.modules().count(), "modules", declarations.count(), "declarations", program.entries().count(), "entries", bindings.length, "bindings");
const entries = program.entries();
const selected = [];
const input = program.root().libraryModule(spec.roots.length);
for (let i = 0; i < entries.count(); i++) {
    const entry = entries.at(i);
    const declaration = program.declaration(program.entry(entry).value().declaration()).value();
    if (declaration.module().same(input) && declaration.exported() && declaration.containingDeclaration() === null) selected.push(entry);
}
const options = new NodeESM(selected, bindings, false, [new JavaScriptSelection(root, "checkSource")]);
const emission = emitJavaScript(program, options);
if (emission.diagnostic !== null) {
    const {code, message, span} = emission.diagnostic;
    throw new Error(code + " " + message + " " + (span === null ? "" : span.key().module() + "@" + span.start()));
}
await publish(process.argv[4], program, emission.project, false, files);
console.log("Emitted", emission.project.files.length, "modules", emission.project.bindings.length, "required bindings");
