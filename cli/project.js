// Describes a project to a compiler. `api` has the functions of the package, of any generation of it.

// The limits of the command. `diagnostics` is how many of them are reported.
export const maxModules = 4096;
export const maxBytes = 64 * 1024 * 1024;

function limit(api, project, diagnostics) {
    api.limitSource(project, maxModules, maxBytes, 4_000_000, diagnostics);
    api.limitAnalysis(project, 512, 500_000_000, 100_000);
    api.limitEvaluation(project, 10_000_000, 256, 32 * 1024 * 1024);
}

function addOperation(api, project, { start, failure, affinity, reentrant, parameters, obligation }) {
    api.addOperation(project, start, failure === "MayFail", affinity === "Independent", reentrant);
    for (const row of parameters) {
        api.addParameter(project, row.normalWrite, row.failureWrite, row.retained, row.callback);
        if (row.condition !== "None" || row.obligation !== null) api.requireCondition(project, row.condition, row.obligation);
    }
    if (obligation !== null) api.requireObligation(project, obligation);
}

// `modules` has rows { instance, module, path, bytes, contract }, `roots` has rows [instance, module], and `mappings` has
// rows [owner, specifier, instance, module]. A contract is { revision, text, operations } or null.
export function describe(api, { application, prelude, diagnostics, modules, roots, mappings = [] }) {
    const project = api.createProject(application, prelude);
    limit(api, project, diagnostics);
    for (const { instance, module, path, bytes, contract } of modules) {
        api.addModule(project, instance, module, bytes);
        api.nameModule(project, module, path);
        if (contract === null) continue;
        api.addContract(project, instance, module, contract.revision, contract.text);
        for (const operation of contract.operations) addOperation(api, project, operation);
    }
    for (const [instance, module] of roots) api.addRoot(project, instance, module);
    for (const row of mappings) api.mapModule(project, ...row);
    return project;
}

// The position of a module in the program. The functions that select an export take it as the root.
export function position(api, program, instance, module) {
    const found = api.programModules(program).findIndex(row => row.instance === instance && row.module === module);
    if (found === -1) throw new Error("The program has no module " + module);
    return found;
}

// `external` is a position in `api.externals(program)`.
export function bind(api, options, external, { revision, specifier, symbol, locations, evidence }) {
    const { artifact, dependencyClosure, importOnlyRun, inert, worker } = evidence;
    api.bindExternal(options, external, revision, api.providerFunction(specifier, symbol, locations),
        api.loadingEvidence(artifact, dependencyClosure, importOnlyRun, inert, worker));
}
