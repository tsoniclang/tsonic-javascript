import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join } from "node:path";
import ts from "typescript";
import { packageOf, typeOf } from "./package.mjs";

export const settings = {
    target: ts.ScriptTarget.ESNext, lib: ["lib.esnext.d.ts"], module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true, exactOptionalPropertyTypes: true, noEmit: true, skipLibCheck: true, types: [],
};

const missing = reason => ({ found: false, reason });

function resolve(name, folder, options = settings) {
    const from = join(folder, "tsonic.mts");
    return ts.resolveModuleName(name, from, options, ts.sys, undefined, undefined, ts.ModuleKind.ESNext).resolvedModule;
}

// The format of the file that Node loads for a name: "module", "commonjs", or null if there is no such file. It is not run.
function formatOf(name, folder) {
    const found = resolve(name, folder, { ...settings, noDtsResolution: true, allowJs: true })?.resolvedFileName;
    // TypeScript prefers the source beside a file.
    const file = found?.replace(/\.([cm]?)ts$/, ".$1js");
    if (file === undefined || !/\.[cm]?js$/.test(file) || !existsSync(file)) return null;
    if (/\.[cm]js$/.test(file)) return file.endsWith(".mjs") ? "module" : "commonjs";
    const type = typeOf(realpathSync(file));
    if (type !== undefined) return type === "module" ? "module" : "commonjs";
    return ts.isExternalModule(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest)) ? "module" : "commonjs";
}

// Whether a name in a folder means the package with these types. `types` is a real path.
export function reaches(name, folder, types) {
    const found = resolve(name, folder)?.resolvedFileName;
    return found !== undefined && realpathSync(found) === types;
}

// `from` is the folder that asks. The program looks the name up from there again.
function library(name, native, types, from, format) {
    const file = realpathSync(types), owner = packageOf(file);
    if (owner === null) return missing("The types in " + file + " belong to no package.");
    return { found: true, name, native, types: file, from, format, folder: owner.folder, package: owner.name, version: owner.version };
}

// Finds the package that `import … from name` means in a module of `folder`. Nothing of the package is run.
export function find(name, folder) {
    // A name with `node:` belongs to the library that declares it.
    if (!name.startsWith("node:") && isBuiltin(name)) {
        const types = resolve("@types/node/package.json", folder)?.resolvedFileName
            ?? [folder, ...parents(folder)].map(at => join(at, "node_modules/@types/node/package.json")).find(existsSync);
        if (types === undefined) return missing("The types of Node are not installed. They are in the package @types/node.");
        return library(name, "node:" + name, join(dirname(types), "index.d.ts"), folder, "module");
    }
    const found = resolve(name, folder);
    if (found === undefined) {
        // The name that a package has to have for this one: `js:` for `js:globals`, `@a/b:` for `@a/b:net`, `@a/b` for `@a/b/c`.
        const own = /^.*?:/.exec(name)?.[0] ?? name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/");
        const installed = [folder, ...parents(folder)].some(at => existsSync(join(at, "node_modules", own)));
        return missing(installed ? `The package ${own} is installed, but it has no code or types for the name ${name}.`
            : `No installed package provides the name ${name}. A package does with the name ${own} in its package.json, or in its tsonic.json if it is written in Tsonic.`);
    }
    if (!/\.d\.[cm]?ts$/.test(found.resolvedFileName)) {
        return missing("The package " + name + " has no types.");
    }
    return library(name, name, found.resolvedFileName, folder, formatOf(name, folder));
}

function* parents(folder) {
    for (let at = dirname(folder); at !== folder; folder = at, at = dirname(at)) yield at;
}
