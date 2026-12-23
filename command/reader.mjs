import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { instanceOf, packageOf, placeOf } from "../libraries/package.mjs";
import { answerSteps, linkSteps } from "./steps.mjs";
import { support, supported } from "./support.mjs";

const root = new URL("../", import.meta.url), load = createRequire(import.meta.url);

export function input({ data, count }) { return data.subarray(0, count); }

export function program() { return "tsonic-js " + JSON.parse(readFileSync(new URL("package.json", root), "utf8")).version; }

export function runtime() { return fileURLToPath(new URL("dist/runtime/", root)); }

function installedAt(name, folder) {
    for (let at = folder; ; at = dirname(at)) {
        const path = join(at, "node_modules", name);
        if (existsSync(path)) return realpathSync(path);
        if (at === dirname(at)) return null;
    }
}

export function installed(folder, application, own) {
    const path = join(folder, "package.json"), found = new Map();
    if (!existsSync(path)) return [];
    const file = JSON.parse(readFileSync(path, "utf8"));
    for (const kind of ["dependencies", "optionalDependencies", "peerDependencies", ...(own ? ["devDependencies"] : [])]) {
        for (const name of Object.keys(file[kind] ?? {})) {
            const place = installedAt(name, folder);
            if (place === null) continue;
            const { name: named, version } = JSON.parse(readFileSync(join(place, "package.json"), "utf8"));
            found.set(instanceOf({ name: named, version, place: placeOf(place, application) }), place);
        }
    }
    return [...found].flat();
}

export function exported(path) {
    const ts = load("typescript");
    const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS), names = new Set();
    const bound = name => {
        if (ts.isIdentifier(name)) names.add(name.text);
        else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bound(element.name);
    };
    const marked = (statement, kind) => statement.modifiers?.some(row => row.kind === kind) ?? false;
    for (const statement of file.statements) {
        if (ts.isExportDeclaration(statement)) {
            const clause = statement.exportClause;
            if (clause === undefined) names.add("*");
            else if (ts.isNamespaceExport(clause)) names.add(clause.name.text);
            else for (const element of clause.elements) names.add(element.name.text);
        } else if (marked(statement, ts.SyntaxKind.ExportKeyword) && !marked(statement, ts.SyntaxKind.DefaultKeyword)) {
            if (ts.isVariableStatement(statement)) for (const row of statement.declarationList.declarations) bound(row.name);
            else if (statement.name !== undefined) names.add(statement.name.text);
        }
    }
    return [...names];
}

const urlOf = path => encodeURI(path.replaceAll("\\", "/")).replaceAll("?", "%3F").replaceAll("#", "%23");

// How a module in `folder` imports a native file. A file of a library has the name of its package, because npm can put the
// library elsewhere when the program is installed. Both paths are real ones.
export function specifier(folder, path, library) {
    const owner = library ? packageOf(path) : null;
    if (owner !== null) {
        const name = join(owner.name, relative(owner.folder, path));
        if (load("../libraries/find.mjs").reaches(name.replaceAll("\\", "/"), folder, path)) return urlOf(name);
    }
    const url = urlOf(relative(folder, path));
    return url.startsWith("../") ? url : "./" + url;
}

export class Reader {
    #uses = [];
    #members = [];
    #sites = [];
    #modules = [];
    #steps = [];
    #at = -1;

    use(instance, folder, specifier) { this.#uses.push({ instance, folder, specifier, names: [] }); }
    name(name) { this.#uses.at(-1).names.push(name); }
    member(name) { this.#members.push(name); }

    read(folder) {
        const { find } = load("../libraries/find.mjs");
        const found = this.#uses.map(row => find(row.specifier, row.folder));
        const uses = this.#uses.map(({ names }, position) => ({ library: found[position], names })).filter(row => row.library.found);
        if (uses.length > 0) this.#modules = supported(load("../libraries/describe.mjs").describe(folder, uses, this.#members), support);
        this.#start(answerSteps(this.#modules, found));
    }

    site(id, instance, module, name) { this.#sites.push({ id, instance, module, name }); }

    link(folder) {
        if (this.#modules.length === 0) return this.#start([]);
        const { reaches } = load("../libraries/find.mjs"), { contentOf } = load("../libraries/homes.mjs"), { isBuiltin } = load("node:module");
        const loads = ({ module, types }) => isBuiltin(module) || reaches(module, folder, types);
        this.#start(linkSteps(this.#sites, this.#modules, { loads, contentOf }));
    }

    #start(steps) {
        this.#steps = [...steps];
        this.#at = -1;
    }

    next() {
        this.#at += 1;
        return this.#at < this.#steps.length;
    }

    #value(position, form) {
        const value = this.#steps[this.#at][position + 1];
        if (typeof value !== form) throw new Error("Expected a " + form + " at " + position + " of " + JSON.stringify(this.#steps[this.#at]));
        return value;
    }

    word() { return this.#steps[this.#at][0]; }
    text(position) { return this.#value(position, "string"); }
    maybe(position) { return this.#steps[this.#at][position + 1] == null ? null : this.text(position); }
    number(position) { return this.#value(position, "number"); }
    truth(position) { return this.#value(position, "boolean"); }

    form(position) {
        const value = this.#steps[this.#at][position + 1];
        return { string: "text", number: "number", boolean: "truth" }[typeof value];
    }
}
