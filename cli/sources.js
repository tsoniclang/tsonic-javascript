import { readFileSync, statSync } from "node:fs";
import { isAbsolute, posix, relative, resolve } from "node:path";
import { locate, modulesOf, original, shown } from "./files.js";
import { Libraries } from "./libraries.js";
import { answer } from "./npm.js";
import { settings, target } from "./package.js";

// The package of the command. Without settings its sources are in the folder itself.
export function application(folder) {
    const found = settings(folder) ?? { name: null, main: null, targets: [target], source: folder, files: "{path}.{target}", output: null };
    if (!found.targets.includes(target)) throw new Error("This package is not made for " + target + ": " + folder);
    return { ...found, instance: "project", folder, library: false };
}

// The logical path of a file of the package.
export function moduleOf(owner, path) {
    const local = relative(owner.source, resolve(path)).replaceAll("\\", "/");
    if (!local || isAbsolute(local) || local.split("/")[0] === "..") throw new Error("Source outside project: " + path);
    return local;
}

// The answers for `collect` from the disk. `contracts` has the contracts of modules of the application by their logical
// path, and `limit` is the number of bytes that all sources may have together.
export class Sources {
    #application;
    #contracts;
    #unused;
    #libraries;
    #limit;
    #remaining;
    #loaded = new Map();

    constructor(application, contracts, limit) {
        this.#application = application;
        this.#contracts = contracts;
        this.#unused = new Set(contracts.keys());
        this.#libraries = new Libraries(application);
        this.#limit = limit;
        this.#remaining = limit;
    }

    #read(path) {
        const size = statSync(path).size;
        if (size > this.#remaining) throw new Error("The sources have more than " + this.#limit + " bytes, with " + shown(path));
        const bytes = readFileSync(path);
        this.#remaining -= bytes.length;
        return bytes;
    }

    #load(instance, module, { path, restricted }) {
        const key = JSON.stringify([instance, module]);
        let row = this.#loaded.get(key);
        if (row === undefined) {
            const contract = instance === this.#application.instance ? this.#contracts.get(module) ?? null : null;
            if (contract !== null) this.#unused.delete(module);
            row = { instance, module, path: shown(path), bytes: this.#read(path), restricted, contract };
            this.#loaded.set(key, row);
        }
        return row;
    }

    source(instance, module) {
        const file = locate(this.#libraries.package(instance), module);
        return file === null ? null : this.#load(instance, module, file);
    }

    root(module) {
        const found = this.source(this.#application.instance, module);
        if (found === null) throw new Error("There is no source " + module);
        return found;
    }

    // Every module of the application.
    all() { return modulesOf(this.#application).map(module => this.root(module)); }

    // What to write in place of a path that names the file of a target, for a finding of the compiler. Null for another one.
    hint({ code, site, spelling }) {
        const owner = this.#libraries.package(site.instance);
        if (code !== "LINK01" || owner === undefined || spelling === null) return null;
        const from = posix.dirname(site.module), stands = original(owner, posix.join(from, spelling).replace(/\.[jt]s$/, "") + ".ts");
        if (stands === null) return null;
        const path = posix.relative(from, stands.module);
        return "Write " + (path.startsWith("../") ? "" : "./") + path + ", which means the file for the target that is built.";
    }

    library(instance, specifier) {
        const found = this.#libraries.find(instance, specifier);
        if (found?.modules === undefined) return found;
        return { sources: found.modules.map(row => this.#load(row.instance, row.module, row.file)) };
    }

    others(rows, members) { return answer(rows, members, this.#application.folder, instance => this.#libraries.package(instance).folder); }

    // The modules of contracts that no module imported.
    unused() { return [...this.#unused]; }
}
