import { readFileSync, statSync } from "node:fs";
import { isAbsolute, join, posix, relative, resolve } from "node:path";
import { locate, modulesOf, original, shown } from "./files.js";
import { Libraries } from "./libraries.js";
import { answer } from "./npm.js";
import { isFile, settings, target } from "./package.js";
import { rulesOf } from "./rules.js";

// The package of the command. Without settings its sources are in the folder itself.
export function application(folder) {
    const found = settings(folder) ?? { name: null, main: null, targets: [target], source: folder, files: "{path}.{target}", native: "{path}", output: null, ambient: [] };
    if (!found.targets.includes(target)) throw new Error("This package is not made for " + target + ": " + folder);
    return { ...found, instance: "project", folder, library: false };
}

// The logical path of a file of the package.
export function moduleOf(owner, path) {
    const local = relative(owner.source, resolve(path)).replaceAll("\\", "/");
    if (!local || isAbsolute(local) || local.split("/")[0] === "..") throw new Error("Source outside project: " + path);
    return local;
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// The answers for `collect` from the disk. `limit` is the number of bytes that all sources may have together.
export class Sources {
    #application;
    #libraries;
    #limit;
    #remaining;
    #loaded = new Map();

    constructor(application, limit) {
        this.#application = application;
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

    #load(instance, module, { path, restricted, common }) {
        const key = JSON.stringify([instance, module]);
        let row = this.#loaded.get(key);
        if (row === undefined) {
            const bytes = this.#read(path);
            row = { instance, module, path: shown(path), bytes, restricted, named: this.#rules(instance, path, bytes),
                form: common === null ? null : { path: shown(common), bytes: this.#read(common) } };
            this.#loaded.set(key, row);
        }
        return row;
    }

    // The rules beside a module with the text for which they are, or null.
    #rules(instance, path, bytes) {
        const file = path.slice(0, -".ts".length) + ".rules.json";
        if (!isFile(file)) return null;
        const { library, targets } = this.#libraries.package(instance);
        if (library && targets.length > 1) throw new Error("A library for several targets has functions for one target: " + shown(file));
        return { text: utf8.decode(bytes), rules: rulesOf(utf8.decode(this.#read(file)), shown(file)) };
    }

    // The native file for a module with rules, or null for another module.
    native(instance, module) {
        if (!this.#loaded.get(JSON.stringify([instance, module]))?.named) return null;
        const { source, native } = this.#libraries.package(instance);
        return join(source, native.replace("{target}", target).replace("{path}", () => module.slice(0, -".ts".length)) + ".mjs");
    }

    // The ambient modules of a package: { specifier, path, start, end } for each.
    ambient(instance) { return this.#libraries.package(instance).ambient; }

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
}
