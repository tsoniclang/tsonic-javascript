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

// What the compiler with this driver does with a case. The folder must not exist.
export async function outcome({ arguments: words, files, runs }, driver, folder) {
    await mkdir(folder, { recursive: true });
    // Without this file Node reads the package.json of a folder around it.
    await writeFile(join(folder, "package.json"), '{"type":"module","private":true}');
    for (const [name, content] of Object.entries(files)) {
        await writeFile(join(folder, name), typeof content === "string" ? content : Buffer.from(content.base64, "base64"));
    }
    const { status, error } = await node(folder, [driver, ...words]);
    if (status === 1) {
        const limit = dimension(error), rows = diagnostics(error);
        if (limit !== null) return { result: "limited", dimension: limit };
        return rows === null ? failed(named(error) ?? error.trim()) : { result: "refused", diagnostics: rows };
    }
    if (status !== 0) return failed(status === null ? "ended by a signal or the time limit" : "status " + status);
    const written = await manifest(folder);
    if (written === null) return failed("no manifest");
    const rows = [];
    for (const { arguments: script, environment } of runs) {
        const run = await node(folder, script, environment);
        rows.push({ status: run.status, output: run.output, error: named(run.error) });
    }
    return { result: "accepted", manifest: written, runs: rows };
}
