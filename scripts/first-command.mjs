// The first build of the command. The released compiler cannot compile it, so this compiler does it, with the list of files
// from `command-package`. The command itself builds the same package afterwards.
import { existsSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join } from "node:path";
import { named, pathTo, planned } from "../command/reader.mjs";
import { linkSteps } from "../command/steps.mjs";
import { support, supported } from "../command/support.mjs";
import { contentOf } from "../libraries/homes.mjs";
import { commandSources, platform, root } from "./command-package.mjs";
import { accepted, collect, emitted, write } from "./project.mjs";

const program = "@tsonic/javascript", node = "@tsonic/node-js";

// The names of Node, as the reader describes them. What the reader leaves out is not told to the compiler here. The build
// by the command itself checks this too.
async function described(api, project, rows) {
    const { describe, find } = await import("../libraries/describe.mjs");
    const uses = rows.map(({ specifier, names }) => ({ library: find(specifier, root), names })), modules = supported(describe(root, uses, api.spelledMembers(project)), support);
    for (const row of modules) {
        api.describeModule(project, row.instance, row.module, row.native, row.content);
        for (const item of row.items) {
            api[item.members === undefined ? "declareItem" : "declareType"](project, item.id, item.name, item.native, item.text);
            for (const member of item.members ?? []) api.declareMember(project, member.id, member.native, member.text);
        }
        for (const { name, id } of row.refers) api.referTo(project, name, id);
        for (const { name, id } of row.passes) api.passOn(project, name, id);
        for (const [name, ...inputs] of row.facts) api[name](project, ...inputs);
    }
    for (const [position, { instance, specifier }] of rows.entries()) {
        const home = modules.find(row => row.libraries.includes(uses[position].library));
        api.mapModule(project, instance, specifier, home.instance, home.module);
    }
    return modules;
}

const calls = { function: "linkFunction", static: "linkStatic", value: "linkValue", object: "linkObject", field: "linkField" };
const fixed = { string: "linkText", number: "linkNumber", boolean: "linkTruth" };

function step(api, options, [name, ...values]) {
    if (name === "refuse") throw new Error(values[0]);
    if (name !== "fixed") api[calls[name]](options, ...values);
    else if (values[1] === null) api.linkNothing(options, values[0]);
    else api[fixed[typeof values[1]]](options, ...values);
}

// A function of a native file, or a member of its class.
function linkNative(api, options, { id, name, method }, from) {
    const [owner, member] = id.slice(id.indexOf("#") + 1).split("(")[0].split(".");
    if (method) return api.linkFunction(options, id, "native", "", "object", member);
    const made = member === "constructor";
    api.linkFunction(options, id, made ? "native new" : "native", from, "named", member === undefined ? name : owner);
    if (member !== undefined && !made) api.linkStatic(options, member);
}

// Writes the command into the new folder `directory`. `place` is where this folder will be, `main` is the file with `main`, and
// `installed` is the folder of `@tsonic/node-js`.
export async function firstCommand(api, directory, place, main = "command/main.ts", installed = join(root, "node_modules", node)) {
    const library = join(installed, "src"), nativeOf = module => join(library, module.replace(/ts$/, "mjs"));
    const sources = await commandSources(main), entry = "backend/" + main;
    const source = (instance, module) => {
        if (instance === program) {
            const row = sources.get(module);
            return row === undefined ? null : { instance, module, bytes: Buffer.from(row.text), named: row.rules === null ? null : row };
        }
        const bytes = readFileSync(join(library, module)), rules = join(library, module.replace(/ts$/, "rules.json"));
        return { instance, module, bytes, named: existsSync(rules) ? { text: bytes.toString(), rules: JSON.parse(readFileSync(rules, "utf8")) } : null };
    };
    let modules = [], open = [];
    const project = await collect(api, true, [source(program, entry)], {
        source,
        library: (instance, specifier) => instance === program ? source(node, specifier.replace(/^node:/, "") + ".ts") : null,
        others: (_, rows) => { open = rows; },
    });
    if (open.length > 0) modules = await described(api, project, open);
    const checked = accepted(api, project), options = api.createOptions(false), sites = api.externals(checked);
    const ownPath = native => native === platform ? planned(place, native) : pathTo(place, native);
    const used = [...new Set(sites.filter(row => row.instance === node).map(row => row.source))], names = named(place, used.map(nativeOf));
    for (const site of sites) {
        if (site.instance === program) linkNative(api, options, site, ownPath(sources.get(site.source).native));
        else if (site.instance === node) linkNative(api, options, site, names[used.indexOf(site.source)]);
    }
    for (const row of linkSteps(sites.map(row => ({ ...row, module: row.source })), modules, { loads: ({ module }) => isBuiltin(module), contentOf })) step(api, options, row);
    await write(directory, emitted(api, checked, options));
}
