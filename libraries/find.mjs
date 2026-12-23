import { existsSync, realpathSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join } from "node:path";
import ts from "typescript";
import { packageOf } from "./package.mjs";

export const settings = {
    target: ts.ScriptTarget.ESNext, lib: ["lib.esnext.d.ts"], module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true, exactOptionalPropertyTypes: true, noEmit: true, skipLibCheck: true, types: [],
};

const missing = reason => ({ found: false, reason });

function resolve(name, folder) {
    const from = join(folder, "tsonic.mts");
    return ts.resolveModuleName(name, from, settings, ts.sys, undefined, undefined, ts.ModuleKind.ESNext).resolvedModule;
}

// Whether Node finds this file by a name from a folder. `file` is a real path, of a native file or of the types of a package.
export function reaches(name, folder, file) {
    const found = resolve(name, folder)?.resolvedFileName;
    // TypeScript answers with the types of a native file, if it has some beside it.
    return found !== undefined && [file, file.replace(/\.mjs$/, ".d.mts")].includes(realpathSync(found));
}

// `from` is the folder that asks. The program looks the name up from there again.
function library(name, native, types, from) {
    const file = realpathSync(types), owner = packageOf(file);
    if (owner === null) return missing("The types in " + file + " belong to no package.");
    return { found: true, name, native, types: file, from, folder: owner.folder, package: owner.name, version: owner.version };
}

// Finds the package that `import … from name` means in a module of `folder`. Nothing of the package is run.
export function find(name, folder) {
    if (isBuiltin(name)) {
        const native = name.startsWith("node:") ? name : "node:" + name;
        const types = resolve("@types/node/package.json", folder)?.resolvedFileName
            ?? [folder, ...parents(folder)].map(at => join(at, "node_modules/@types/node/package.json")).find(existsSync);
        if (types === undefined) return missing("The types of Node are not installed. They are in the package @types/node.");
        return library(name, native, join(dirname(types), "index.d.ts"), folder);
    }
    const found = resolve(name, folder);
    if (found === undefined) return missing("There is no package " + name + " in node_modules.");
    if (!/\.d\.[cm]?ts$/.test(found.resolvedFileName)) {
        return missing("The package " + name + " has no types.");
    }
    return library(name, name, found.resolvedFileName, folder);
}

function* parents(folder) {
    for (let at = dirname(folder); at !== folder; folder = at, at = dirname(at)) yield at;
}
