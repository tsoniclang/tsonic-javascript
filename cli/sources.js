import { readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { locate, shown, target } from "./files.js";
import { Libraries } from "./libraries.js";
import { question, reasons } from "./npm.js";
import { settings } from "./package.js";

// The package of the command. Without settings its sources are in the folder itself.
export function application(folder) {
    const found = settings(folder) ?? { name: null, targets: [target], source: folder };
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

    library(instance, specifier) {
        const found = this.#libraries.find(instance, specifier);
        if (found?.modules === undefined) return found;
        return { sources: found.modules.map(row => this.#load(row.instance, row.module, row.file)) };
    }

    async others(rows, members) { return reasons(await question(rows, members, instance => this.#libraries.package(instance).folder)); }

    // The modules of contracts that no module imported.
    unused() { return [...this.#unused]; }
}
