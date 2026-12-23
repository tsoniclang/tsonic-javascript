// The whole program of the command: the frontend, this backend and the command, with the library `node:`. The first build
// uses this list of files, because the released compiler cannot compile the command.
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { collect } from "../cli/collect.js";
import { answer } from "../cli/npm.js";
import { rulesOf } from "../cli/rules.js";
import { application, Sources } from "../cli/sources.js";
import { targetSources } from "./target-sources.mjs";

export const backend = "@tsonic/javascript", command = "@tsonic/command", root = fileURLToPath(new URL("..", import.meta.url));

export async function commandProject(api, input, folder, main = "command/main.ts") {
    const spec = JSON.parse(await readFile(join(input, "project.json"), "utf8")), host = spec.packageInstance;
    const declared = new Map(spec.modules.map(row => [row.source, row])), files = new Map(), roots = [];
    const add = (instance, module, path, bytes, named) => {
        const row = { instance, module, path, bytes, restricted: false, form: null, named };
        files.set(instance + " " + module, row);
        return row;
    };
    for (const path of spec.sources) add(host, path, path, await readFile(join(input, "src", path)), declared.get(path) ?? null);
    await targetSources((path, bytes, named) => add(backend, path, path, bytes, named), () => {});
    for (const path of (await readdir(folder, { recursive: true })).map(path => path.split(sep).join("/")).sort()) {
        if (!path.endsWith(".ts")) continue;
        add(command, path, "@command/" + path, await readFile(join(folder, path)), null);
    }
    const own = (await readdir(join(root, "command"))).filter(path => path.endsWith(".ts")).sort().map(path => "command/" + path);
    for (const module of new Set([...own, main])) {
        const text = await readFile(join(root, module));
        const rules = join(root, module.replace(/ts$/, "rules.json"));
        const named = existsSync(rules) ? { text: text.toString(), rules: rulesOf(await readFile(rules, "utf8"), rules) } : null;
        const row = add(backend, module, module, text, named);
        if (module === main) roots.push(row);
    }
    // Names of the command and the backend: `@command/run`, `@base/id`. Every other name is that of a library.
    const project = { ...application(root), instance: backend }, sources = new Sources(project, 64 * 1024 * 1024);
    const instanceOf = instance => instance === command || instance === host ? backend : instance;
    const result = await collect(api, { application: true, diagnostics: 10000, roots }, {
        source: (instance, module) => files.get(instance + " " + module) ?? sources.source(instance, module),
        library(instance, specifier) {
            if (!specifier.startsWith("@") || specifier.startsWith("@tsonic/")) return sources.library(instanceOf(instance), specifier);
            const name = specifier.slice(1) + ".ts";
            const row = name.startsWith("command/") ? files.get(command + " " + name.slice("command/".length)) : files.get(host + " " + name);
            return row === undefined ? { reason: "The compiler has no file " + specifier + "." } : { sources: [row] };
        },
        // The command names every module that it uses.
        ambient: instance => [backend, command, host].includes(instance) ? [] : sources.ambient(instance),
        others: (rows, members) => sources.others(rows.map(row => ({ ...row, instance: instanceOf(row.instance) })), members),
    });
    return { ...result, sources, declarations: spec.modules };
}
