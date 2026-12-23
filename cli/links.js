// The parts of a conversion of the reader, and its name for the backend.
function partsOf({ kind, empty, of, inputs, result }) {
    if (kind === "nullable") return [empty === "undefined" ? "undefined" : "null", [of]];
    if (kind === "union") return [kind, of.map(row => row.form)];
    return [kind, kind === "function" ? [...inputs, result] : []];
}

function convert(api, options, value) {
    const [kind, parts] = partsOf(value);
    api.linkValue(options, kind, parts.length);
    for (const part of parts) convert(api, options, part);
}

function add(api, options, { id, kind, access, inputs, result }) {
    api.linkFunction(options, id, kind, access.module, access.how, access.name);
    for (const value of [...inputs, result]) convert(api, options, value);
}

// Gives the backend the links of the reader for the functions that a program can reach. `sites` are rows of `externals`,
// and `modules` is the answer of the reader that the compiler got. `loads` says whether the output can load the module of
// an import, and `contentOf` gives the state of a library now. The result has the findings.
export function linkLibraries(api, options, sites, modules, { loads, contentOf }) {
    const homes = new Map(modules.map(row => [JSON.stringify([row.instance, row.module]), row])), findings = new Set();
    const states = new Map();
    const current = ({ instance, content, origin }) => {
        if (!states.has(instance)) states.set(instance, origin === null || contentOf(origin) === content);
        return states.get(instance);
    };
    for (const { id, instance, source, name } of sites) {
        const home = homes.get(JSON.stringify([instance, source]));
        if (home === undefined) continue;
        const refuse = reason => findings.add("JS_PROVIDER " + name + " of " + instance + " " + reason);
        if (!current(home)) {
            refuse("is described from another state of the library");
            continue;
        }
        // The backend compares the number of links with the functions.
        for (const link of home.links.filter(row => row.id === id)) {
            if (loads(link.access)) add(api, options, link);
            else refuse("is in a copy of " + link.access.module + " that the output cannot load");
        }
    }
    return [...findings];
}
