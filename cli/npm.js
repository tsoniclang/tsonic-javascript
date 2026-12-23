import { isBuiltin } from "node:module";
import { support as current, supported } from "./support.js";

// The question to the reader for npm. `rows` are rows of `wantedModules`, `members` is the list of `spelledMembers`, and
// `folderOf` gives the folder of the package that asks. The result has the inputs of `describe` in `uses` and `members`.
// `found` has what the reader knows about the package of each row.
export async function question(rows, members, folderOf) {
    // This loads TypeScript, so only a program with a name for npm pays for it.
    const { find } = await import("../libraries/find.mjs");
    const found = rows.map(row => find(row.specifier, folderOf(row.instance)));
    const uses = rows.map(({ names }, position) => ({ library: found[position], names })).filter(row => row.library.found);
    return { found, uses, members };
}

const unusable = ({ package: name, version }) => ({ reason: "The compiler cannot use " + name + " " + version + " yet, because it has no Tsonic source." });

// The described modules, and for each row the module it means or the reason that it has none. `folder` is the folder of
// the application.
export async function answer(rows, members, folder, folderOf, support = current) {
    const { found, uses } = await question(rows, members, folderOf);
    if (!support.descriptions || uses.length === 0) return { modules: [], answers: found.map(row => row.found ? unusable(row) : { reason: row.reason }) };
    const { describe } = await import("../libraries/describe.mjs");
    const modules = supported(describe(folder, uses, members), support);
    const home = library => {
        const { instance, module } = modules.find(row => row.libraries.includes(library));
        return { instance, module };
    };
    return { modules, answers: found.map(row => row.found ? home(row) : { reason: row.reason }) };
}

// Whether the output in a folder gets the described copy of a package when it imports the name.
export async function loader(folder) {
    const { find } = await import("../libraries/find.mjs");
    return ({ module, types }) => isBuiltin(module) || find(module, folder).types === types;
}
