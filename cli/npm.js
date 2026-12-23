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

// Why each row has no module.
export function reasons({ found }) {
    return found.map(row => row.found
        ? "The compiler cannot use " + row.package + " " + row.version + " yet, because it has no Tsonic source." : row.reason);
}
