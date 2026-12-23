import { describeModules } from "./describe.js";
import { addSource, limit } from "./project.js";

// Makes a project from its roots and from what they import. `api` has the functions of the compiler, of any generation.
// `roots` are sources as `addSource` takes them. `supply` finds the others:
//   source(instance, module)      the source of a module in the package that asks, or null
//   library(instance, specifier)  { sources } for a name of a Tsonic library, { reason }, or null for any other name
//   ambient(instance)             { specifier, path, start, end } for each ambient module of a package, with its place
//   others(rows, members)         { modules, answers } for the names that are left, in a promise: described modules, and for
//                                 each name { instance, module } of one of them or { reason }
// The result has the project and the described modules.
export async function collect(api, { application, diagnostics, roots }, supply) {
    const project = api.createProject(application), added = new Set(), packages = new Set();
    let described = [];
    limit(api, project, diagnostics);
    const add = source => {
        const key = JSON.stringify([source.instance, source.module]);
        if (added.has(key)) return;
        added.add(key);
        addSource(api, project, source);
        if (packages.has(source.instance)) return;
        packages.add(source.instance);
        for (const { specifier, path, start, end } of supply.ambient(source.instance)) api.useAmbient(project, source.instance, specifier, path, start, end);
    };
    for (const source of roots) {
        add(source);
        api.addRoot(project, source.instance, source.module);
    }
    // Answers a row. The result is false for a name that no Tsonic library has.
    function answer({ instance, specifier, path }) {
        if (path !== null) {
            const source = supply.source(instance, path);
            if (source === null) api.answerMissing(project, instance, path);
            else add(source);
            return true;
        }
        const found = supply.library(instance, specifier);
        if (found === null) return false;
        if (found.sources === undefined) api.answerUnknown(project, instance, specifier, found.reason);
        else for (const source of found.sources) {
            add(source);
            api.mapModule(project, instance, specifier, source.instance, source.module);
        }
        return true;
    }
    for (;;) {
        const { state, rows } = api.wantedModules(project);
        if (state !== "open") return { project, described };
        // Every row is answered before the next question, so this must not stop at the first one.
        if (rows.filter(answer).length > 0) continue;
        const { modules, answers } = await supply.others(rows, api.spelledMembers(project));
        described = modules;
        describeModules(api, project, modules);
        for (const [position, { instance, specifier }] of rows.entries()) {
            const found = answers[position];
            if (found.reason === undefined) api.mapModule(project, instance, specifier, found.instance, found.module);
            else api.answerUnknown(project, instance, specifier, found.reason);
        }
        return { project, described };
    }
}
