import { concat, join3, join4, join5, join6 } from "./text.js";
import { inputAt } from "./platform/input.js";
import { Error, move, type uint32 } from "./platform/core.js";
import { appendRow, createList, editRow, item, rowCount } from "./platform/rows.js";
import type { CheckedProgram } from "@tsonic/host";
import { Body } from "./body.js";
import { Frame } from "./frame.js";
import { planLocations } from "./locations.js";
import { Plan } from "./plan.js";
import { JavaScriptEmission, JavaScriptExport, JavaScriptFile, JavaScriptProject, type JavaScriptArgument, type NodeESM, type JavaScriptBinding } from "./project.js";
import { identifier, quote } from "./text.js";

export { JavaScriptBinding, JavaScriptSelection, LoadingEvidence, NodeESM } from "./platform/defaults.js";
export type { JavaScriptArgument, JavaScriptResult, JavaScriptDiagnostic, JavaScriptEmission, JavaScriptExport, JavaScriptFile, JavaScriptProject, TargetCode } from "./project.js";

export function emitJavaScript(CheckedProgram: CheckedProgram, options: NodeESM): JavaScriptEmission {
    let plan = new Plan(CheckedProgram, options);
    plan.roots(CheckedProgram, options);
    if (plan.diagnostic !== null) return new JavaScriptEmission(null, plan.diagnostic);
    planLocations(CheckedProgram, options, plan);
    if (plan.diagnostic !== null) return new JavaScriptEmission(null, plan.diagnostic);
    for (let i: uint32 = 0; i < rowCount(plan.entries); i += 1) {
        const proc = item(plan.entries, i);
        const module = proc.module;
        const entry = CheckedProgram.entry(proc.ref);
        const declaration = CheckedProgram.declaration(entry.value().declaration());
        const signature = CheckedProgram.type(entry.value().callableType());
        const output = CheckedProgram.type(signature.value().resultType());
        const result = declaration.value().functionKind() === "Ordinary" ? entry.value().resultType() : output.value().typeArgument(0);
        const ctx = new Frame(CheckedProgram, options, i, proc.ref, result);
        let body = new Body(plan, i);
        const text = body.render(ctx);
        if (plan.diagnostic !== null) return new JavaScriptEmission(null, plan.diagnostic);
        appendRow(editRow(plan.modules, module).definitions, text);
    }
    let exports = createList<JavaScriptExport>();
    for (let i: uint32 = 0; i < rowCount(plan.publications); i += 1) {
        const publication = item(plan.publications, i);
        const path = item(plan.modules, publication.module).path;
        const name = publication.name;
        const proc = item(plan.entries, publication.proc);
        let parameters = createList<JavaScriptArgument>();
        for (let k: uint32 = 0; k < rowCount(proc.homes); k += 1) {
            const home = plan.homes.at(item(proc.homes, k));
            const mode: JavaScriptArgument = !home.indirect ? "Direct" : home.dynamic || home.selector === null ? "Location" : "Cell";
            appendRow<JavaScriptArgument>(parameters, mode);
        }
        appendRow(exports, new JavaScriptExport(proc.ref, path, name, move(parameters),
            plan.homes.at(proc.result).indirect ? "Location" : "Direct"));
        const own = publication.module === proc.module;
        const local = own ? proc.name : plan.linkName(proc);
        const alias = name === local ? "" : concat(" as ", (identifier(name) ? name : quote(name)));
        const from = own ? "" : concat(" from ", quote(concat("./", item(plan.modules, proc.module).path)));
        appendRow(editRow(plan.modules, publication.module).definitions, join6("export { ", local, alias, " }", from, ";"));
    }
    for (let i: uint32 = 0; i < rowCount(plan.entries); i += 1) {
        const proc = item(plan.entries, i);
        if (proc.linked && !proc.publishesOwnName) {
            const link = plan.linkName(proc);
            const alias = link === proc.name ? "" : concat(" as ", link);
            appendRow(editRow(plan.modules, proc.module).definitions, join4("export { ", proc.name, alias, " };"));
        }
    }
    let files = createList<JavaScriptFile>();
    const sources = CheckedProgram.modules();
    for (let i: uint32 = 0; i < rowCount(plan.modules); i += 1) {
        const module = item(plan.modules, i);
        const key = CheckedProgram.source(sources.at(module.unit)).value().key();
        appendRow(files, new JavaScriptFile(module.path, module.render(), key));
    }
    let launcher: string | null = null;
    const main = plan.main;
    if (main !== null) {
        launcher = "start.mjs";
        const proc = item(plan.entries, main);
        const path = item(plan.modules, proc.module).path;
        const head = join5("import { ", CheckedProgram.entry(proc.ref).value().name(), " as run } from ", quote(concat("./", path)), ";");
        const entry = concat(head, "\nrun();\n");
        if (options.worker) {
            const bootstrap = join3("import { isMainThread, Worker } from \"node:worker_threads\";\n",
                "if (isMainThread) new Worker(new URL(\"./worker.mjs\", import.meta.url));\n",
                "else await import(\"./worker.mjs\");\n");
            appendRow(files, new JavaScriptFile(launcher, bootstrap, null));
            appendRow(files, new JavaScriptFile("worker.mjs", entry, null));
        } else appendRow(files, new JavaScriptFile(launcher, entry, null));
    }
    let bindings = createList<JavaScriptBinding>();
    for (let i: uint32 = 0; i < rowCount(plan.bindings); i += 1) {
        const binding = inputAt(options.bindings, item(plan.bindings, i));
        if (binding === null) throw new Error("Missing selected provider");
        appendRow(bindings, binding);
    }
    return new JavaScriptEmission(new JavaScriptProject(move(files), move(exports), launcher, move(bindings)), null);
}
