import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join } from "node:path";
import ts from "typescript";

export const settings = {
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true, exactOptionalPropertyTypes: true, noEmit: true, skipLibCheck: true, types: [],
};

const missing = reason => ({ found: false, reason });

function packageOf(file) {
    for (let folder = dirname(file); ; folder = dirname(folder)) {
        const path = join(folder, "package.json");
        if (existsSync(path)) {
            const bytes = readFileSync(path), { name, version } = JSON.parse(bytes);
            if (name !== undefined && version !== undefined) return { folder, name, version, bytes };
        }
        if (folder === dirname(folder)) return null;
    }
}

function resolve(name, folder) {
    const from = join(folder, "tsonic.mts");
    return ts.resolveModuleName(name, from, settings, ts.sys, undefined, undefined, ts.ModuleKind.ESNext).resolvedModule;
}

function library(name, native, types) {
    const file = realpathSync(types), owner = packageOf(file);
    if (owner === null) return missing("The types in " + file + " belong to no package.");
    const content = createHash("sha256").update(owner.bytes).update(readFileSync(file)).digest("hex");
    return { found: true, name, native, types: file, folder: owner.folder, package: owner.name, version: owner.version, content };
}

// Finds the package that `import … from name` means in a module of `folder`. Nothing of the package is run.
export function find(name, folder) {
    if (isBuiltin(name)) {
        const native = name.startsWith("node:") ? name : "node:" + name;
        const types = resolve("@types/node/package.json", folder)?.resolvedFileName
            ?? [folder, ...parents(folder)].map(at => join(at, "node_modules/@types/node/package.json")).find(existsSync);
        if (types === undefined) return missing("The types of Node are not installed. They are in the package @types/node.");
        return library(name, native, join(dirname(types), "index.d.ts"));
    }
    const found = resolve(name, folder);
    if (found === undefined) return missing("There is no package " + name + " in node_modules.");
    if (!ts.fileExtensionIs?.(found.resolvedFileName, ".ts") && !/\.d\.[cm]?ts$/.test(found.resolvedFileName)) {
        return missing("The package " + name + " has no types.");
    }
    return library(name, name, found.resolvedFileName);
}

function* parents(folder) {
    for (let at = dirname(folder); at !== folder; folder = at, at = dirname(at)) yield at;
}
