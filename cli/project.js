import { stateRules } from "./rules.js";

// The parts of a project. `api` has the functions of the package, of any generation of it.

// The limits of the command. `diagnostics` is how many of them are reported.
const maxModules = 4096;
export const maxBytes = 64 * 1024 * 1024;

export function limit(api, project, diagnostics) {
    api.limitSource(project, maxModules, maxBytes, 4_000_000, diagnostics);
    api.limitAnalysis(project, 512, 500_000_000, 100_000);
    api.limitEvaluation(project, 10_000_000, 256, 32 * 1024 * 1024);
}

// Adds a source { instance, module, path, bytes, restricted, form, named }. `module` is the key and the logical path, and
// `path` is for messages. `form` is { path, bytes } of the file for all targets if another one is in force, or null. `named` is { text, rules } for a module with functions without a body, or null.
export function addSource(api, project, { instance, module, path, bytes, restricted, form, named }) {
    api.addModule(project, instance, module, bytes);
    api.nameModule(project, module, path);
    if (restricted) api.restrictModule(project, instance, module);
    if (form !== null) {
        api.addForm(project, instance, module + " for all targets", form.bytes);
        api.nameModule(project, module, form.path);
    }
    if (named !== null) stateRules(api, project, { instance, module }, named.text, named.rules);
}

// The position of a module in the program. The functions that select an export take it as the root.
export function position(api, program, instance, module) {
    const found = api.programModules(program).findIndex(row => row.instance === instance && row.module === module);
    if (found === -1) throw new Error("The program has no module " + module);
    return found;
}
