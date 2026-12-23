import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { isFile, target } from "./package.js";

// The path of a file in messages, from the folder of the command.
export const shown = path => relative(process.cwd(), path).replaceAll("\\", "/");

const ending = ".ts";

// The module that the file of a target stands for: { module, target }, or null for the path of an ordinary module. Both
// are paths from the folder of the sources.
export function original({ targets, files }, path) {
    const name = path.slice(0, -ending.length);
    for (const other of targets) {
        const [before, after] = files.replace("{target}", other).split("{path}");
        if (name.length > before.length + after.length && name.startsWith(before) && name.endsWith(after)) {
            return { module: name.slice(before.length, name.length - after.length) + ending, target: other };
        }
    }
    return null;
}

// The file in force for a module of a package that is made for this target: { path, restricted, common }, or null. `module`
// is the logical path, `a/b.ts`. `restricted` says that the module exists for this target only. `common` is the file for all
// targets if it is not in force, or null.
export function locate(owner, module) {
    if (!module.endsWith(ending) || original(owner, module) !== null) return null;
    const { source, targets, files, library } = owner, name = module.slice(0, -ending.length);
    const common = join(source, module), own = join(source, files.replace("{target}", target).replace("{path}", () => name) + ending);
    if (!isFile(own)) return isFile(common) ? { path: common, restricted: false, common: null } : null;
    if (library && targets.length > 1) throw new Error("A library for several targets has a file for one target: " + shown(own));
    const both = isFile(common);
    return { path: own, restricted: !both, common: both ? common : null };
}

// All modules of a package that exist for this target, in the order of their paths.
export function modulesOf(owner) {
    const found = new Set();
    (function visit(folder) {
        for (const entry of readdirSync(folder, { withFileTypes: true })) {
            const path = join(folder, entry.name);
            if (entry.isDirectory()) {
                if (entry.name !== "node_modules" && !entry.name.startsWith(".") && path !== owner.output) visit(path);
            } else if (entry.isFile() && entry.name.endsWith(ending)) {
                const local = relative(owner.source, path).replaceAll("\\", "/"), stands = original(owner, local);
                if (stands === null || stands.target === target) found.add(stands?.module ?? local);
            }
        }
    })(owner.source);
    return [...found].sort();
}
