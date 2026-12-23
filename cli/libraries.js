import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { instanceOf, placeOf } from "../libraries/package.mjs";
import { locate } from "./files.js";
import { isFile, readJson, settings, target } from "./package.js";

const reserved = /^tsonic(?:[/:]|$)/;

// The module that `specifier` means in a library with this name, or null if the name does not cover it.
function covered(name, specifier) {
    if (name.endsWith(":")) return specifier.startsWith(name) ? specifier.slice(name.length) : null;
    if (specifier === name) return "index";
    return specifier.startsWith(name + "/") ? specifier.slice(name.length + 1) : null;
}

function installed(name, folder) {
    for (let at = folder; ; at = dirname(at)) {
        const path = join(at, "node_modules", name);
        if (existsSync(path)) return realpathSync(path);
        if (at === dirname(at)) return null;
    }
}

// The installed Tsonic libraries of an application. A package has its settings, { instance, folder }, and in
// `library` whether it is one.
export class Libraries {
    #application;
    #packages = new Map();
    // For each package its direct libraries, read when it asks for the first name.
    #direct = new Map();
    #known = new Map();

    constructor(application) {
        this.#application = application;
        this.#packages.set(application.instance, application);
    }

    package(instance) { return this.#packages.get(instance); }

    #library(folder) {
        const found = settings(folder);
        if (found === null) return null;
        if (found.name === null) throw new Error("A library needs a name in " + join(folder, "tsonic.json"));
        const { name, version } = readJson(join(folder, "package.json"));
        const instance = instanceOf({ name, version, place: placeOf(folder, this.#application.folder) });
        const row = this.#packages.get(instance) ?? { ...found, instance, folder, library: true };
        this.#packages.set(instance, row);
        return row;
    }

    #of(owner) {
        const known = this.#direct.get(owner.instance);
        if (known !== undefined) return known;
        const path = join(owner.folder, "package.json"), found = new Set();
        if (isFile(path)) {
            const file = readJson(path);
            const kinds = ["dependencies", "optionalDependencies", "peerDependencies", ...(owner.library ? [] : ["devDependencies"])];
            for (const kind of kinds) {
                for (const name of Object.keys(file[kind] ?? {})) {
                    const folder = installed(name, owner.folder), library = folder === null ? null : this.#library(folder);
                    if (library !== null) found.add(library);
                }
            }
        }
        this.#direct.set(owner.instance, [...found]);
        return [...found];
    }

    #find(instance, specifier) {
        if (reserved.test(specifier)) return { reason: "Names that begin with tsonic belong to no library." };
        const owners = this.#of(this.#packages.get(instance)).map(library => ({ library, module: covered(library.name, specifier) }))
            .filter(row => row.module !== null);
        if (owners.length === 0) return null;
        const modules = [];
        for (const { library, module } of owners) {
            const { reason, file } = this.#module(library, module);
            if (reason === undefined) modules.push({ instance: library.instance, module: module + ".ts", file });
            else if (owners.length === 1) return { reason };
        }
        if (modules.length === owners.length) return { modules };
        return { reason: "Several installed libraries have this name: " + owners.map(row => row.library.instance).join(", ") + "." };
    }

    #module(library, module) {
        const { instance, targets, name } = library;
        if (!targets.includes(target)) return { reason: "The library " + instance + " is not made for " + target + "." };
        if (module.split("/").some(part => part === "" || part === "." || part === "..")) return { reason: "The library " + name + " has no module with such a name." };
        const file = locate(library, module + ".ts");
        return file === null ? { reason: "The library " + instance + " has no module " + module + "." } : { file };
    }

    // What a name means for a package: { modules } with rows { instance, module, file }, { reason } if there is none, or
    // null if no Tsonic library has the name.
    find(instance, specifier) {
        const key = JSON.stringify([instance, specifier]);
        if (!this.#known.has(key)) this.#known.set(key, this.#find(instance, specifier));
        return this.#known.get(key);
    }
}
