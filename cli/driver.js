#!/usr/bin/env node
import { resolve } from "node:path";
import { collect } from "./collect.js";
import * as api from "./index.js";
import { linkLibraries } from "./links.js";
import { linkNative, realFolder } from "./native.js";
import { maxBytes, position } from "./project.js";
import { publish } from "./publish.js";
import { checkReport, emissionReport } from "./report.js";
import { application, moduleOf, Sources } from "./sources.js";

const common = "[--worker] [--diagnostics COUNT]";
const usage = "Usage: tsonic-js build " + common + "\n       tsonic-js " + common + " --out DIR (--app FILE | --library FILE --export NAME ...)";

// The options of both forms, and where they end.
function leading(args) {
    const options = { worker: false, count: 200 };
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
        if (option === "--diagnostics" && /^[1-9][0-9]*$/.test(value) && Number(value) <= 0xffffffff) options.count = Number(value);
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

// Says how the output in a folder reaches the functions without a body. The result has the findings.
async function link(options, program, folder, sources, described) {
    const sites = api.externals(program);
    const findings = await linkNative(api, options, sites, site => sources.native(site.instance, site.source), folder);
    if (described.length === 0) return findings;
    const [{ loader }, { contentOf }] = await Promise.all([import("./npm.js"), import("../libraries/homes.mjs")]);
    return [...findings, ...linkLibraries(api, options, sites, described, { loads: await loader(folder), contentOf })];
}

async function compile({ worker, count, build, ...given }) {
    const owner = application(process.cwd()), key = path => moduleOf(owner, path);
    const { application: runs, directory, file, names } = build ? planned(owner) : given;
    const sources = new Sources(owner, maxBytes), roots = file === null ? sources.all() : [sources.root(key(file))];
    if (roots.length === 0) throw new Error("There is no source in " + owner.source);
    const { project, described } = await collect(api, { application: runs, diagnostics: count, roots }, sources);
    const check = api.checkSource(project), { program } = check;
    if (program === null) return checkReport(check, row => sources.hint(row));
    if (directory === null) {
        console.log("Checked " + roots.length + (roots.length === 1 ? " module" : " modules"));
        return [];
    }
    const options = api.createOptions(worker);
    for (const name of names) api.selectName(options, position(api, program, owner.instance, roots[0].module), name);
    const findings = await link(options, program, realFolder(resolve(directory)), sources, described);
    if (findings.length > 0) return findings;
    const emission = api.emitJavaScript(program, options), { project: output, diagnostic } = emission;
    if (diagnostic !== null) return [emissionReport(emission)];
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
