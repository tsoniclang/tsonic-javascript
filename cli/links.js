// The parts of a conversion of the reader, and its name for the backend.
function partsOf({ kind, empty, of, inputs, rest, result }) {
    if (kind === "nullable") return [empty === "undefined" ? "undefined" : "null", [of]];
    if (kind === "union") return [kind, of.map(row => row.form)];
    if (kind === "function") return [rest ? "rest" : kind, [...inputs, result]];
    // The library passes on what it got from the program.
    if (kind === "type") return ["same", []];
    return [kind, ["list", "task", "promise"].includes(kind) ? [of] : []];
}

function convert(api, options, value) {
    const [kind, parts] = partsOf(value);
    api.linkValue(options, kind, parts.length);
    for (const part of parts) convert(api, options, part);
}

// How the backend calls the kinds of the reader that need no form of their own. A member has no access: it is reached by its object.
const forms = { method: "function", static: "function" };

function add(api, options, { id, kind, access, name, inputs, result }) {
    const { module, how, name: exported } = access ?? { module: "", how: "object", name };
    api.linkFunction(options, id, forms[kind] ?? kind, module, how, exported);
    if (kind === "static") api.linkStatic(options, name);
    // The output makes plain data itself.
    if (kind !== "make") for (const value of [...inputs, result]) convert(api, options, value);
}

const fixed = { string: "linkText", number: "linkNumber", boolean: "linkTruth" };

function addObject(api, options, { id, fields }) {
    api.linkObject(options, id);
    for (const row of fields) {
        if (row.fixed === null) api.linkNothing(options, row.name);
        else if (row.fixed !== undefined) api[fixed[typeof row.fixed]](options, row.name, row.fixed);
        else {
            api.linkField(options, row.name, row.optional);
            convert(api, options, row.convert);
        }
    }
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
            if (link.access === undefined || link.access === null || loads(link.access)) add(api, options, link);
            else refuse("is in a copy of " + link.access.module + " that the output cannot load");
        }
    }
    for (const row of modules) for (const link of row.links) if (link.kind === "data") addObject(api, options, link);
    return [...findings];
}
