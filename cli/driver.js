#!/usr/bin/env node
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import * as api from "./index.js";
import { explanation } from "./messages.js";
import { publish } from "./publish.js";
import { contracts, providers } from "./manifests.js";

const usage = "Usage: tsonic-js [--worker] [--diagnostics COUNT] [--contracts FILE] [--providers FILE] --out DIR (--app FILE | --library FILE --export NAME ...) [SOURCE ...]";

const maxModules = 4096;
const maxBytes = 64 * 1024 * 1024;

function key(path) {
    const local = relative(process.cwd(), resolve(path));
    if (!local || isAbsolute(local) || local.split(sep)[0] === "..") throw new Error("Source outside project: " + path);
    return local.split(sep).join("/");
}

function position(path, line, column) {
    return path + ":" + (line + 1) + ":" + (column + 1);
}

function report(result) {
    const kind = api.outcomeKind(result);
    if (kind === "Invalid") {
        const code = api.inputIssue(result);
        console.error(code, api.inputField(result), api.inputPath(result) ?? api.inputModule(result) ?? "", explanation(code));
    } else if (kind === "Limited") {
        console.error("Frontend", api.limitKind(result), "exceeded for", api.limitDimension(result), "during",
            api.limitOperation(result), "used", api.limitUsed(result), "requested", String(api.limitRequested(result)),
            "limit", api.limitCeiling(result));
        for (let site = api.limitSite(result); site !== null; site = api.requestSite(site)) {
            const module = api.siteModule(site);
            const start = api.siteStart(site);
            if (module !== null) console.error("  at", module + (start === null ? "" : "@" + start));
        }
    } else {
        for (let i = 0; i < api.diagnosticCount(result); ++i) {
            const code = api.diagnosticCode(result,i);
            const parts = [position(api.diagnosticPath(result,i), api.diagnosticLine(result,i), api.diagnosticColumn(result,i)), code];
            const spelling = api.diagnosticSpelling(result,i);
            const production = api.diagnosticProduction(result,i);
            const expected = api.diagnosticExpected(result,i);
            const actual = api.diagnosticActual(result,i);
            if (spelling !== null) parts.push(JSON.stringify(spelling));
            if (production !== null) parts.push("in", production);
            if (expected !== null) parts.push("expected", String(expected));
            if (actual !== null) parts.push("found", String(actual));
            parts.push(explanation(code));
            console.error(parts.join(" "));
            for (let n = 0; n < api.relatedCount(result,i); ++n) {
                console.error("  related", position(api.relatedPath(result,i,n), api.relatedLine(result,i,n), api.relatedColumn(result,i,n)));
            }
        }
    }
}

async function compile(args) {

    let worker = false;
    let offset = 0;
    let count = 200;
    let contractFile = null;
    let providerFile = null;
    const seen = new Set();
    while (offset < args.length && args[offset] !== "--out") {
        const option = args[offset];
        if (!option || seen.has(option)) throw new Error(usage);
        seen.add(option);
        offset += 1;
        if (option === "--worker") {
            worker = true;
            continue;
        }
        const value = args[offset];
        if (!value || value.startsWith("--")) throw new Error(usage);
        offset += 1;
        if (option === "--contracts") contractFile = value;
        else if (option === "--providers") providerFile = value;
        else if (option === "--diagnostics" && /^[1-9][0-9]*$/.test(value) && Number(value) <= 0xffffffff) count = Number(value);
        else throw new Error(usage);
    }
    const limits = api.projectLimits(maxModules, maxBytes, 4_000_000, count, 512, 500_000_000,
        100_000, 10_000_000, 256, 32 * 1024 * 1024);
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
    const root = api.moduleKey("project", key(file));
    const inputs = [];
    let remaining = maxBytes;
    if (sources.length >= maxModules) throw new Error("Too many source modules");
    const modules = contractFile === null ? null : await contracts(contractFile, key, maxBytes);
    for (const path of [file, ...sources]) {
        const identity = key(path);
        const info = await stat(path);
        if (!info.isFile() || info.size > remaining) throw new Error("Invalid or oversized source: " + path);
        const bytes = await readFile(path);
        remaining -= bytes.length;
        if (remaining < 0) throw new Error("Source byte limit exceeded");
        const contract = modules?.get(identity) ?? null;
        inputs.push(api.projectSource(api.moduleKey("project", identity), identity, path, bytes, contract));
        modules?.delete(identity);
    }
    if (modules !== null && modules.size !== 0) throw new Error("Contract module missing from sources " + modules.keys().next().value);
    const project = mode === "--app" ? api.application(root, inputs, [], limits, true)
        : api.library([root], inputs, [], limits, true);
    const outcome = api.checkSource(project);
    if (api.outcomeKind(outcome) !== "Accepted") {
        report(outcome);
        process.exitCode = 1;
        return;
    }
    const program = api.checkedProgram(outcome);
    const selections = names.map(name => api.compilerSelection(program, 0, name));
    const bindings = providerFile === null ? [] : await providers(program, api.declarationCount(outcome), providerFile, key, maxBytes);
    const emission = api.emitJavaScript(program, api.projectOptions(bindings, selections, worker, []));
    if (emission.diagnostic !== null) {
        const { code, message } = emission.diagnostic;
        const site = api.diagnosticSite(emission.diagnostic);
        console.error(site === null ? "" : site.source + "@" + site.start, code, message);
        process.exitCode = 1;
        return;
    }
    if (!emission.project) throw new Error("Missing emission result");
    await publish(directory, emission.project, worker, binding => api.bindingSite(program, binding));
}

compile(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
