import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { SourceSite } from "./compiler.js";
import type { JavaScriptBinding, JavaScriptProject } from "./project.js";

export async function publish(destination: string, project: JavaScriptProject, worker: boolean,
    site: (binding: JavaScriptBinding) => SourceSite,
    runtime: ReadonlyMap<string, Uint8Array> = new Map()): Promise<void> {
    const paths = new Set<string>();
    for (const file of project.files) {
        if (!/^(?:module[0-9]+|start|worker)\.mjs$/.test(file.path) || paths.has(file.path)) {
            throw new Error("Invalid or duplicate ESM output path: " + file.path);
        }
        paths.add(file.path);
    }
    const directory = resolve(destination);
    if (existsSync(directory)) throw new Error("Output path already exists: " + directory);
    await mkdir(dirname(directory), { recursive: true });
    const staging = await mkdtemp(directory + ".tmp-");
    try {
        for (const file of project.files) await writeFile(join(staging, file.path), file.text, { flag: "wx" });
        if (runtime.size !== 0) {
            await mkdir(join(staging, "platform"));
            for (const [name, contents] of runtime) {
                if (!/^(?:platform\.mjs|platform\/(?:[a-z]+\.js|package\.json))$/.test(name)) {
                    throw new Error("Invalid runtime path " + name);
                }
                await writeFile(join(staging, name), contents, { flag: "wx" });
            }
        }
        const entries = project.exports.map(({ module, name, parameters, result }) => ({ module, name, parameters, result }));
        const bindings = project.bindings.map(binding => {
            const { source, start } = site(binding);
            const { revision, specifier, symbol, convention, evidence } = binding;
            const { artifact, dependencyClosure, importOnlyRun, inert, profile } = evidence;
            return { source, start, revision, specifier, symbol, convention,
                evidence: { artifact, dependencyClosure, importOnlyRun, inert, profile } };
        });
        const manifest = { profile: worker ? "NodeWorker" : "Node", launcher: project.launcher, entries, bindings };
        await writeFile(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
        await rename(staging, directory);
    } catch (error) {
        await rm(staging, { recursive: true, force: true });
        throw error;
    }
    for (const file of project.files) console.log(join(directory, file.path));
}
