import { readFile, stat } from "node:fs/promises";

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
    return {
        normalWrite: choice(value, "normalWrite", "None", "Contents", "Replace"),
        failureWrite: choice(value, "failureWrite", "None", "Contents", "Replace"),
        retained: flag(value, "retained"), callback: choice(value, "callback", "Never", "DuringCall", "Retained"),
        condition: choice(value, "condition", "None", "ExcludeSignedMinimum", "Residual"), obligation: obligation(value),
    };
}

function operation(value) {
    return {
        start: start(value), parameters: rows(value, "parameters").map(parameter),
        failure: choice(value, "failure", "Never", "MayFail"), affinity: choice(value, "affinity", "Independent", "CallingThread"),
        reentrant: flag(value, "reentrant"), obligation: obligation(value),
    };
}

// The contract of each source with external declarations: { revision, text, operations }.
export async function contracts(path, key, limit) {
    const result = new Map();
    for (const row of await manifest(path, "modules", limit)) {
        const source = key(text(row, "source"));
        if (result.has(source)) throw new Error("Duplicate contract module " + source);
        result.set(source, { revision: text(row, "revision"), text: text(row, "text"), operations: rows(row, "operations").map(operation) });
    }
    return result;
}

function provider(row, key) {
    const evidence = field(row, "evidence");
    return {
        source: key(text(row, "source")), start: start(row), revision: text(row, "revision"),
        specifier: text(row, "specifier"), symbol: text(row, "symbol"),
        locations: choice(row, "convention", "Locations", "Values") === "Locations",
        evidence: {
            artifact: text(evidence, "artifact"), dependencyClosure: text(evidence, "dependencyClosure"),
            importOnlyRun: text(evidence, "importOnlyRun"), inert: flag(evidence, "inert"),
            worker: choice(evidence, "profile", "Node", "NodeWorker") === "NodeWorker",
        },
    };
}

export async function providers(path, key, limit) {
    return (await manifest(path, "bindings", limit)).map(row => provider(row, key));
}

// Gives each provider to the external function at its place. `sites` are the functions that the program can reach.
// A provider for another declaration of the contracts is not needed.
export function pair(providers, sites, contracts) {
    const place = ({ source, start }) => source + "@" + start;
    const reached = new Map(sites.map((site, position) => [place(site), position]));
    const declared = new Set();
    for (const [source, { operations }] of contracts) for (const { start } of operations) declared.add(place({ source, start }));
    const result = [];
    for (const provider of providers) {
        const name = place(provider);
        if (!declared.delete(name)) throw new Error("Unknown or repeated external declaration " + name);
        const external = reached.get(name);
        if (external !== undefined) result.push({ external, provider });
    }
    return result;
}
