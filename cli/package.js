import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const fields = ["name", "main", "targets", "source", "files", "native", "output", "ambient"];
const record = value => typeof value === "object" && value !== null && !Array.isArray(value);

export const isFile = path => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

export function readJson(path) {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path)));
    if (!record(value)) throw new Error("Expected an object in " + path);
    return value;
}

function targetsOf(value, wrong) {
    const names = record(value) ? Object.keys(value) : value;
    if (!Array.isArray(names) || names.length === 0 || new Set(names).size !== names.length) throw wrong("targets");
    for (const name of names) if (typeof name !== "string" || !/^[a-z][a-z0-9-]*$/.test(name)) throw wrong("targets");
    return names;
}

// The settings in the `tsonic.json` of a folder: { name, targets, source }, or null without such a file.
export function settings(folder) {
    const path = join(folder, "tsonic.json");
    if (!isFile(path)) return null;
    const value = readJson(path), wrong = field => new Error("Wrong field " + field + " in " + path);
    for (const field of Object.keys(value)) if (!fields.includes(field)) throw new Error("Unknown field " + field + " in " + path);
    for (const field of ["name", "main", "source", "files", "native", "output"]) {
        if (value[field] !== undefined && (typeof value[field] !== "string" || value[field] === "")) throw wrong(field);
    }
    const { name = null, targets, source = "src", files = "{path}.{target}", ambient = [] } = value;
    if (name !== null && (/^\.{0,2}(?:\/|$)/.test(name) || /^tsonic(?:[/:]|$)/.test(name))) throw wrong("name");
    if (/^\/|\\|(?:^|\/)\.\.(?:\/|$)/.test(source)) throw wrong("source");
    if (files !== "{path}.{target}") throw new Error("The pattern " + files + " for files is not supported yet, in " + path);
    if (!Array.isArray(ambient)) throw wrong("ambient");
    if (ambient.length > 0) throw new Error("Ambient modules are not supported yet, in " + path);
    return { name, targets: targetsOf(targets, wrong), source: resolve(folder, source) };
}
