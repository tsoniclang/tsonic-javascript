import type { CheckedProgram } from "@tsonic/host";
import { Body } from "./body.js";
import { planLocations } from "./locations.js";
import { Plan } from "./plan.js";
import { JavaScriptEmission, JavaScriptExport, JavaScriptFile, JavaScriptProject, type JavaScriptArgument, type NodeESM } from "./project.js";
import { identifier, quote } from "./text.js";

export { JavaScriptBinding, JavaScriptSelection, LoadingEvidence, NodeESM } from "./platform/defaults.js";
export type { JavaScriptArgument, JavaScriptResult, JavaScriptDiagnostic, JavaScriptEmission, JavaScriptExport, JavaScriptFile, JavaScriptProject, TargetCode } from "./project.js";

export function emitJavaScript(program: CheckedProgram, options: NodeESM): JavaScriptEmission {
    const plan = new Plan(program, options);
    plan.roots();
    if (plan.diagnostic !== null) return new JavaScriptEmission(null, plan.diagnostic);
    planLocations(plan);
    if (plan.diagnostic !== null) return new JavaScriptEmission(null, plan.diagnostic);
    for (const proc of plan.entries) {
        const text = new Body(plan, proc).render();
        if (plan.diagnostic !== null) return new JavaScriptEmission(null, plan.diagnostic);
        proc.module.definitions.push(text);
    }
    const exports: JavaScriptExport[] = [];
    for (const publication of plan.publications) {
        const { module, proc, name } = publication;
        const parameters = proc.homes.map((slot): JavaScriptArgument => {
            const home = plan.homes.at(slot);
            return !home.indirect ? "Direct" : home.dynamic || home.selector === null ? "Location" : "Cell";
        });
        exports.push(new JavaScriptExport(proc.ref, module.path, name, parameters,
            plan.homes.at(proc.result).indirect ? "Location" : "Direct"));
        const local = module === proc.module ? proc.name : proc.linkName();
        const alias = name === local ? "" : " as " + (identifier(name) ? name : quote(name));
        const from = module === proc.module ? "" : " from " + quote("./" + proc.module.path);
        module.definitions.push("export { " + local + alias + " }" + from + ";");
    }
    for (const proc of plan.entries) {
        if (proc.linked && !proc.publishesOwnName) {
            const alias = proc.linkName() === proc.name ? "" : " as " + proc.linkName();
            proc.module.definitions.push("export { " + proc.name + alias + " };");
        }
    }
    const files: JavaScriptFile[] = [];
    for (const module of plan.modules) files.push(new JavaScriptFile(module.path, module.render(), module.source.key()));
    let launcher: string | null = null;
    if (plan.main !== null) {
        launcher = "start.mjs";
        const head = "import { " + plan.main.entry.name() + " as run } from " + quote("./" + plan.main.module.path) + ";";
        const start = options.worker
            ? 'import { isMainThread, Worker } from "node:worker_threads";\n'
                + 'if (isMainThread) new Worker(new URL(import.meta.url));\nelse run();\n'
            : "run();\n";
        files.push(new JavaScriptFile(launcher, head + "\n" + start, null));
    }
    return new JavaScriptEmission(new JavaScriptProject(files, exports, launcher, plan.bindings), null);
}
