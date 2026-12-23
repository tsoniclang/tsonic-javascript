import { join, relative } from "node:path";
import { isFile } from "./package.js";

// The target of this package.
export const target = "js";

// The path of a file in messages, from the folder of the command.
export const shown = path => relative(process.cwd(), path).replaceAll("\\", "/");

// The file in force for a module of a package that is made for this target: { path, restricted }, or null. `module` is
// the logical path, `a/b.ts`. `restricted` says that the module exists for this target only.
export function locate({ source, targets, library }, module) {
    const name = module.slice(0, -".ts".length);
    if (!module.endsWith(".ts") || targets.some(other => name.endsWith("." + other))) return null;
    const common = join(source, module), own = join(source, name + "." + target + ".ts");
    if (!isFile(own)) return isFile(common) ? { path: common, restricted: false } : null;
    if (library && targets.length > 1) throw new Error("A library for several targets has a file for one target: " + shown(own));
    if (isFile(common)) throw new Error("A module with a file for one target and one for all targets is not supported yet: " + shown(own));
    return { path: own, restricted: true };
}
