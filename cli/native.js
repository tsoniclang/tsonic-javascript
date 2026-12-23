import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { shown } from "./files.js";
import { isFile } from "./package.js";
import { memberOf } from "./rules.js";

// The names that a file exports: { names, open }. An open file can have more names than its text shows.
async function exportsOf(path) {
    // This loads TypeScript, so only a program with native files pays for it.
    const { default: ts } = await import("typescript");
    const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS), names = new Set();
    let open = false;
    const bound = name => {
        if (ts.isIdentifier(name)) names.add(name.text);
        else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bound(element.name);
    };
    for (const statement of file.statements) {
        if (ts.isExportDeclaration(statement)) {
            const clause = statement.exportClause;
            if (clause === undefined) open = true;
            else if (ts.isNamespaceExport(clause)) names.add(clause.name.text);
            else for (const element of clause.elements) names.add(element.name.text);
        } else if (statement.modifiers?.some(row => row.kind === ts.SyntaxKind.ExportKeyword) && !statement.modifiers.some(row => row.kind === ts.SyntaxKind.DefaultKeyword)) {
            if (ts.isVariableStatement(statement)) for (const row of statement.declarationList.declarations) bound(row.name);
            else if (statement.name !== undefined) names.add(statement.name.text);
        }
    }
    return { names, open };
}

// The specifier of a file for a module in the folder. Both are real paths.
function specifierOf(folder, path) {
    const local = relative(folder, path).replaceAll("\\", "/");
    const url = encodeURI(local).replaceAll("?", "%3F").replaceAll("#", "%23");
    return url.startsWith("../") ? url : "./" + url;
}

// Gives the backend the exports of native files. `sites` are rows of `externals`, `fileOf(site)` is the path of the native
// file for a function with rules or null for another function, and `folder` is the real folder of the output. The result
// has the findings.
export async function linkNative(api, options, sites, fileOf, folder) {
    const files = new Map(), findings = [], refused = new Set();
    for (const site of sites) {
        const path = fileOf(site);
        if (path === null) continue;
        if (!files.has(path)) files.set(path, isFile(path) ? { ...await exportsOf(path), specifier: specifierOf(folder, realpathSync(path)) } : null);
        const file = files.get(path), member = memberOf(site.id), wanted = member === null ? site.name : member.owner;
        // A class is refused once, at its first function.
        const refuse = reason => {
            if (!refused.has(reason)) findings.push(site.source + "@" + site.start + " JS_PROVIDER " + reason);
            refused.add(reason);
        };
        if (file === null) refuse("There is no native file " + shown(path) + " for " + wanted + ".");
        else if (!file.open && !file.names.has(wanted)) refuse("The native file " + shown(path) + " does not export " + wanted + ".");
        else if (site.method) api.linkFunction(options, site.id, "native", "", "object", member.name);
        else {
            const made = member?.name === "constructor";
            api.linkFunction(options, site.id, made ? "native new" : "native", file.specifier, "named", wanted);
            if (member !== null && !made) api.linkStatic(options, member.name);
        }
    }
    return findings;
}

// The real path of a folder that need not exist yet.
export function realFolder(path) {
    try {
        return realpathSync(path);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const above = dirname(path);
        if (above === path) throw error;
        return join(realFolder(above), basename(path));
    }
}
