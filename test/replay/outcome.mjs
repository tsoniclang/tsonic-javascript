import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { diagnostics, dimension, named, node } from "./command.mjs";

const failed = error => ({ result: "failed", error });

async function manifest(folder) {
    try {
        return JSON.parse(await readFile(join(folder, "out/manifest.json"), "utf8"));
    } catch {
        return null;
    }
}

// The names of the output modules are free. They are numbered here in the order in which the entries name them.
function numbered(written) {
    const names = [...new Set(written.entries.map(entry => entry.module))];
    return { ...written, entries: written.entries.map(entry => ({ ...entry, module: "module" + names.indexOf(entry.module) + ".mjs" })) };
}

async function store(folder, files) {
    for (const [name, content] of Object.entries(files)) {
        await writeFile(join(folder, name), typeof content === "string" ? content : Buffer.from(content.base64, "base64"));
    }
}

// The scripts that import the module of the first entry, with its name in this output.
function resolved(files, written) {
    const scripts = Object.entries(files).filter(([, content]) => typeof content === "string" && content.includes("./out/@entry"));
    return Object.fromEntries(scripts.map(([name, content]) => [name, content.replaceAll("./out/@entry", "./out/" + written.entries[0].module)]));
}

// The arguments without the sources after the root and its exports. Only 0.2.0 needs them.
function rooted(words) {
    let end = words.findIndex(word => word === "--app" || word === "--library") + 2;
    if (end === 1) return words;
    while (words[end] === "--export") end += 2;
    return words.slice(0, end);
}

// What the compiler with this driver does with a case. The folder must not exist. `listed` says that the driver is the
// one of 0.2.0, which needs every source in its arguments.
export async function outcome({ arguments: words, files, runs }, driver, folder, listed = false) {
    await mkdir(folder, { recursive: true });
    // Without this file Node reads the package.json of a folder around it.
    await writeFile(join(folder, "package.json"), '{"type":"module","private":true}');
    await store(folder, files);
    const { status, error } = await node(folder, [driver, ...(listed ? words : rooted(words))]);
    if (status === 1) {
        const limit = dimension(error), rows = diagnostics(error);
        if (limit !== null) return { result: "limited", dimension: limit };
        return rows === null ? failed(named(error) ?? error.trim()) : { result: "refused", diagnostics: rows };
    }
    if (status !== 0) return failed(status === null ? "ended by a signal or the time limit" : "status " + status);
    const written = await manifest(folder);
    if (written === null) return failed("no manifest");
    await store(folder, resolved(files, written));
    const rows = [];
    for (const { arguments: script, environment } of runs) {
        const run = await node(folder, script, environment);
        rows.push({ status: run.status, output: run.output, error: named(run.error) });
    }
    return { result: "accepted", manifest: numbered(written), runs: rows };
}
