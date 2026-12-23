// The parts of a project. `api` has the functions of the package, of any generation of it.

// The limits of the command. `diagnostics` is how many of them are reported.
const maxModules = 4096;
export const maxBytes = 64 * 1024 * 1024;

export function limit(api, project, diagnostics) {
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

// Adds a source { instance, module, path, bytes, restricted, contract }. `module` is the key and the logical path, and
// `path` is for messages. A contract is { revision, text, operations } or null.
export function addSource(api, project, { instance, module, path, bytes, restricted, contract }) {
    api.addModule(project, instance, module, bytes);
    api.nameModule(project, module, path);
    if (restricted) api.restrictModule(project, instance, module);
    if (contract === null) return;
    api.addContract(project, instance, module, contract.revision, contract.text);
    for (const operation of contract.operations) addOperation(api, project, operation);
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
