#!/usr/bin/env node
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import * as api from "./index.js";
import { contracts, pair, providers } from "./manifests.js";
import { bind, describe, maxBytes, maxModules, position } from "./project.js";
import { publish } from "./publish.js";
import { checkReport, emissionReport } from "./report.js";

const usage = "Usage: tsonic-js [--worker] [--diagnostics COUNT] [--contracts FILE] [--providers FILE] --out DIR (--app FILE | --library FILE --export NAME ...) [SOURCE ...]";
const instance = "project";

function key(path) {
    const local = relative(process.cwd(), resolve(path));
    if (!local || isAbsolute(local) || local.split(sep)[0] === "..") throw new Error("Source outside project: " + path);
    return local.split(sep).join("/");
}

// The options before `--out`, and where they end.
function leading(args) {
    const options = { worker: false, count: 200, contractFile: null, providerFile: null };
    const seen = new Set();
    let offset = 0;
    while (offset < args.length && args[offset] !== "--out") {
        const option = args[offset];
        if (!option || seen.has(option)) throw new Error(usage);
        seen.add(option);
        offset += 1;
        if (option === "--worker") {
            options.worker = true;
            continue;
        }
        const value = args[offset];
        if (!value || value.startsWith("--")) throw new Error(usage);
        offset += 1;
        if (option === "--contracts") options.contractFile = value;
        else if (option === "--providers") options.providerFile = value;
        else if (option === "--diagnostics" && /^[1-9][0-9]*$/.test(value) && Number(value) <= 0xffffffff) options.count = Number(value);
        else throw new Error(usage);
    }
    return { options, offset };
}

function parse(args) {
    const { options, offset } = leading(args);
    const [out, directory, mode, file, ...sources] = args.slice(offset);
    if (out !== "--out" || !directory || (mode !== "--library" && mode !== "--app") || !file) throw new Error(usage);
    const names = [];
    while (sources[0] === "--export") {
        const name = sources[1];
        if (!name || mode !== "--library") throw new Error(usage);
        names.push(name);
        sources.splice(0, 2);
    }
    if (mode === "--library" && !names.length) throw new Error(usage);
    if (sources.length >= maxModules) throw new Error("Too many source modules");
    return { ...options, directory, application: mode === "--app", names, paths: [file, ...sources] };
}

// The modules in the order of the command. Every contract belongs to one of them.
async function read(paths, declared) {
    const modules = [], left = new Set(declared.keys());
    let remaining = maxBytes;
    for (const path of paths) {
        const module = key(path);
        const info = await stat(path);
        if (!info.isFile() || info.size > remaining) throw new Error("Invalid or oversized source: " + path);
        const bytes = await readFile(path);
        remaining -= bytes.length;
        if (remaining < 0) throw new Error("Source byte limit exceeded");
        modules.push({ instance, module, path, bytes, contract: left.delete(module) ? declared.get(module) : null });
    }
    for (const module of left) throw new Error("Contract module missing from sources " + module);
    return modules;
}

async function compile({ worker, count, contractFile, providerFile, directory, application, names, paths }) {
    const declared = contractFile === null ? new Map() : await contracts(contractFile, key, maxBytes);
    const modules = await read(paths, declared);
    const root = modules[0].module;
    const check = api.checkSource(describe(api, { application, prelude: true, diagnostics: count, modules, roots: [[instance, root]] }));
    const { program } = check;
    if (program === null) return checkReport(check);
    const options = api.createOptions(worker);
    for (const name of names) api.selectName(options, position(api, program, instance, root), name);
    const supplied = providerFile === null ? [] : await providers(providerFile, key, maxBytes);
    for (const { external, provider } of pair(supplied, api.externals(program), declared)) bind(api, options, external, provider);
    const { project, diagnostic } = api.emitJavaScript(program, options);
    if (diagnostic !== null) return [emissionReport(diagnostic)];
    for (const path of await publish(directory, project)) console.log(path);
    return [];
}

try {
    const lines = await compile(parse(process.argv.slice(2)));
    for (const line of lines) console.error(line);
    if (lines.length !== 0) process.exitCode = 1;
} catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
}
