// How the output reaches the functions of libraries, by the id of their declaration.
export class Links {
    #modules = new Set();
    #rows = new Map();

    // `modules` is the answer of the reader that the compiler got.
    constructor(modules) {
        for (const { instance, module, content, links } of modules) {
            this.#modules.add(JSON.stringify([instance, module]));
            for (const { id, kind, access = null, owner = null, name, inputs = [], result = null, fields = null } of links) {
                const row = { id, instance, module, content, import: access, form: kind, owner, name, inputs, result, fields };
                this.#rows.set(id, [...this.#rows.get(id) ?? [], row]);
            }
        }
    }

    // The one row of an id, or why there is none.
    #find(site, loads) {
        const [row, another] = this.#rows.get(site.id) ?? [];
        if (row === undefined) return "has no link";
        if (another !== undefined) return "has two links";
        if (row.instance !== site.instance || row.module !== site.source || row.content !== site.content) return "has a link for another state of the library";
        const self = row.import === null && row.form !== "make" ? 1 : 0;
        if (site.locations || site.arity !== row.inputs.length + self) return "has a link that does not fit its inputs";
        if (row.import !== null && !loads(row.import)) return "is in a copy of " + row.import.module + " that the output cannot load";
        return row;
    }

    // Compares the external functions that a program reaches with the table. `sites` are rows of `externals` with the id
    // of the declaration and the content of its module. `loads` says whether the output can load the module of an import.
    // Functions of files are not looked at. `uses` has the position and the link of each function, and `findings` says why
    // the program is refused.
    compare(sites, loads) {
        const uses = [], findings = [];
        for (const [external, site] of sites.entries()) {
            if (!this.#modules.has(JSON.stringify([site.instance, site.source]))) continue;
            const link = this.#find(site, loads);
            if (typeof link === "string") findings.push("JS_PROVIDER " + site.name + " of " + site.instance + " " + link);
            else uses.push({ external, link });
        }
        return { uses, findings };
    }
}
