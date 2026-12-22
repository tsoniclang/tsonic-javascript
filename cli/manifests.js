import { readFile, stat } from "node:fs/promises";
import * as api from "./index.js";

function record(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value, name) {
    if (!record(value) || !Object.hasOwn(value, name)) {
        throw new Error("Missing manifest field " + name);
    }
    return value[name];
}

function text(value, name) {
    const result = field(value, name);
    if (typeof result !== "string") throw new Error("Expected text for " + name);
    return result;
}

function flag(value, name) {
    const result = field(value, name);
    if (typeof result !== "boolean") throw new Error("Expected boolean for " + name);
    return result;
}

function choice(value, name, ...choices) {
    const input = text(value, name);
    for (const option of choices) if (option === input) return option;
    throw new Error("Invalid " + name + " in manifest");
}

function start(value) {
    const position = field(value, "start");
    if (typeof position !== "number" || !Number.isInteger(position) || position < 0 || position > 0xffffffff) {
        throw new Error("Expected a zero-based UTF-16 start position");
    }
    return position;
}

function obligation(value) {
    const result = field(value, "obligation");
    if (result === null || typeof result === "string") return result;
    throw new Error("Expected obligation text or null");
}

function rows(value, name) {
    const values = field(value, name);
    if (!Array.isArray(values)) throw new Error("Expected a list for " + name);
    return values;
}

async function manifest(path, name, limit) {
    const info = await stat(path);
    if (!info.isFile() || info.size > limit) throw new Error("Invalid or oversized manifest " + path);
    const bytes = await readFile(path);
    if (bytes.length > limit) throw new Error("Oversized manifest " + path);
    const json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return rows(json, name);
}

function parameter(value) {
    return api.parameter(
        choice(value, "normalWrite", "None", "Contents", "Replace"),
        choice(value, "failureWrite", "None", "Contents", "Replace"),
        flag(value, "retained"), choice(value, "callback", "Never", "DuringCall", "Retained"),
        choice(value, "condition", "None", "ExcludeSignedMinimum", "Residual"), obligation(value));
}

function operation(value) {
    return api.operation(start(value), rows(value, "parameters").map(parameter),
        choice(value, "failure", "Never", "MayFail"), choice(value, "affinity", "Independent", "CallingThread"),
        flag(value, "reentrant"), obligation(value));
}

export async function contracts(path, key, limit) {
    return contractModules(await manifest(path, "modules", limit), key);
}

export function contractModules(modules, key) {
    const result = new Map();
    for (const row of modules) {
        const source = key(text(row, "source"));
        if (result.has(source)) throw new Error("Duplicate contract module " + source);
        result.set(source, api.contract(api.moduleKey("project", source), text(row, "revision"), text(row, "text"),
            rows(row, "operations").map(operation)));
    }
    return result;
}

export async function providers(program, count, path, key, limit) {
    const index = new Map();
    for (let i = 0; i < count; ++i) {
        const site = api.externalSite(program, i);
        if (site === null) continue;
        let operations = index.get(site.source);
        if (!operations) {
            operations = new Map();
            index.set(site.source, operations);
        }
        operations.set(site.start, i);
    }
    const result = [];

    for (const row of await manifest(path, "bindings", limit)) {
        const source = key(text(row, "source"));
        const operations = index.get(source);
        const offset = start(row);
        const ref = operations?.get(offset);
        if (ref === undefined) throw new Error("Unknown or repeated external declaration " + source + "@" + offset);
        operations?.delete(offset);
        const evidence = field(row, "evidence");
        result.push(api.projectProvider(program, ref, text(row, "revision"), text(row, "specifier"), text(row, "symbol"),
            text(evidence, "artifact"), text(evidence, "dependencyClosure"), text(evidence, "importOnlyRun"),
            flag(evidence, "inert"), choice(evidence, "profile", "Node", "NodeWorker") === "NodeWorker",
            choice(row, "convention", "Locations", "Values") === "Locations"));
    }
    return result;
}
