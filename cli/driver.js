#!/usr/bin/env node
import { collect } from "./collect.js";
import * as api from "./index.js";
import { contracts, pair, providers } from "./manifests.js";
import { bind, maxBytes, position } from "./project.js";
import { publish } from "./publish.js";
import { checkReport, emissionReport } from "./report.js";
import { application, moduleOf, Sources } from "./sources.js";

const common = "[--worker] [--diagnostics COUNT] [--contracts FILE] [--providers FILE]";
const usage = "Usage: tsonic-js build " + common + "\n       tsonic-js " + common + " --out DIR (--app FILE | --library FILE --export NAME ...)";

// The options of both forms, and where they end.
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
    if (args[0] === "build") {
        const { options, offset } = leading(args.slice(1));
        if (offset !== args.length - 1) throw new Error(usage);
        return { ...options, build: true };
    }
    const { options, offset } = leading(args);
    const [out, directory, mode, file, ...rest] = args.slice(offset);
    if (out !== "--out" || !directory || (mode !== "--library" && mode !== "--app") || !file) throw new Error(usage);
    const names = [];
    while (rest[0] === "--export") {
        const name = rest[1];
        if (!name || mode !== "--library") throw new Error(usage);
        names.push(name);
        rest.splice(0, 2);
    }
    if (rest.length > 0 || (mode === "--library" && !names.length)) throw new Error(usage);
    return { ...options, build: false, directory, application: mode === "--app", names, file };
}

// What the settings of the package say. A library has no output.
function planned(owner) {
    if (owner.output === null) throw new Error("There is no tsonic.json in " + owner.folder);
    const { main, output: directory } = owner;
    return main === null ? { application: false, directory: null, file: null, names: [] } : { application: true, directory, file: main, names: [] };
}

async function compile({ worker, count, contractFile, providerFile, build, ...given }) {
    const owner = application(process.cwd()), key = path => moduleOf(owner, path);
    const { application: runs, directory, file, names } = build ? planned(owner) : given;
    const declared = contractFile === null ? new Map() : await contracts(contractFile, key, maxBytes);
    const sources = new Sources(owner, declared, maxBytes), roots = file === null ? sources.all() : [sources.root(key(file))];
    if (roots.length === 0) throw new Error("There is no source in " + owner.source);
    const { project } = await collect(api, { application: runs, prelude: true, diagnostics: count, roots }, sources);
    const check = api.checkSource(project), { program } = check;
    if (program === null) return checkReport(check, row => sources.hint(row));
    for (const module of sources.unused()) throw new Error("The program does not import the module of a contract: " + module);
    if (directory === null) {
        console.log("Checked " + roots.length + (roots.length === 1 ? " module" : " modules"));
        return [];
    }
    const options = api.createOptions(worker);
    for (const name of names) api.selectName(options, position(api, program, owner.instance, roots[0].module), name);
    const supplied = providerFile === null ? [] : await providers(providerFile, key, maxBytes);
    for (const { external, provider } of pair(supplied, api.externals(program), declared)) bind(api, options, external, provider);
    const { project: output, diagnostic } = api.emitJavaScript(program, options);
    if (diagnostic !== null) return [emissionReport(diagnostic)];
    for (const path of await publish(directory, output, { replace: build })) console.log(path);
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
