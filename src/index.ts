import type { CheckedProgram } from "@tsonic/host";
import { Body } from "./body.js";
import { planLocations } from "./locations.js";
import { Plan } from "./plan.js";
import { JavaScriptEmission, JavaScriptExport, JavaScriptFile, JavaScriptProject, type JavaScriptArgument, type NodeESM } from "./project.js";
import { identifier, quote } from "./text.js";

export { JavaScriptBinding, LoadingEvidence, NodeESM } from "./project.js";
export type { JavaScriptArgument, JavaScriptResult, JavaScriptDiagnostic, JavaScriptEmission, JavaScriptExport, JavaScriptFile, JavaScriptProject, TargetCode } from "./project.js";

export function emitJavaScript(program: CheckedProgram, options: NodeESM): JavaScriptEmission {
    const plan = new Plan(program, options);
    plan.roots();
    if (plan.diagnostic !== null) return JavaScriptEmission.refused(plan.diagnostic);
    planLocations(plan);
    if (plan.diagnostic !== null) return JavaScriptEmission.refused(plan.diagnostic);
    for (const proc of plan.entries) {
        const text = new Body(plan, proc).render();
        if (plan.diagnostic !== null) return JavaScriptEmission.refused(plan.diagnostic);
        proc.module.definitions.push(text);
    }
    const exports: JavaScriptExport[] = [];
    for (const proc of plan.entries) {
        if (proc.exported) {
            const name = proc.entry.name();
            const parameters = proc.homes.map((home): JavaScriptArgument =>
                !home.indirect ? "Direct" : home.dynamic || home.selector === null ? "Location" : "Cell");
            exports.push(new JavaScriptExport(proc.ref, proc.module.path, name, parameters,
                proc.result.indirect ? "Location" : "Direct"));
            const alias = name === proc.name ? "" : " as " + (identifier(name) ? name : quote(name));
            proc.module.definitions.push("export { " + proc.name + alias + " };");
        }
        if (proc.linked && (!proc.exported || proc.entry.name() !== proc.name)) {
            proc.module.definitions.push("export { " + proc.name + " };");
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
    return JavaScriptEmission.emitted(new JavaScriptProject(files, exports, launcher, plan.bindings));
}
