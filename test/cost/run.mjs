// Compiles the measured programs and measures them. Loading, timing and
// allocation counts happen on a worker of its own for both profiles.
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { settingsOf } from "../support/project.mjs";

const [command] = process.argv.slice(2);
if (!command) throw new Error("Usage: node test/cost/run.mjs COMMAND");
await mkdir(".temp", { recursive: true });
const work = await mkdtemp(resolve(".temp/cost-"));

async function size(folder) {
    const files = (await readdir(folder, { recursive: true })).filter(file => file.endsWith(".mjs"));
    return (await Promise.all(files.map(async file => (await stat(join(folder, file))).size))).reduce((sum, bytes) => sum + bytes, 0);
}

const groups = [];
for (const [root, worker, ...names] of [
    ["loops.ts", false, "scalar", "guarded", "indexed", "location", "specialized", "dispatch", "closure", "cleanup"],
    ["maps.ts", false, "counted", "walked", "thinned", "collected"],
    ["shared.ts", false, "retain", "upgrade"], ["shared.ts", true, "retain", "upgrade"], ["worker.ts", true, "atomic", "locked"],
]) {
    const label = root + (worker ? "/worker" : "/node"), folder = join(work, label.replace("/", "-"));
    await mkdir(folder);
    await copyFile(new URL(root, import.meta.url), join(folder, root));
    await writeFile(join(folder, "tsonic.json"), JSON.stringify(settingsOf({ root, names, worker })));
    execFileSync(process.execPath, [resolve(command), "build"], { cwd: folder });
    const { exports: entries } = JSON.parse(await readFile(join(folder, "out/manifest.json"), "utf8"));
    groups.push({ label, names, url: pathToFileURL(join(folder, "out", entries[0].module)).href, bytes: await size(join(folder, "out")) });
}
groups.sort((a, b) => a.label.localeCompare(b.label));
console.log(JSON.stringify({ node: process.version, v8: process.versions.v8, cpu: cpus()[0].model,
    os: process.platform, arch: process.arch, controlBytes: (await stat(new URL("./control.mjs", import.meta.url))).size }));
const worker = new Worker(new URL("./measure.mjs", import.meta.url), { workerData: groups });
worker.once("error", error => { throw error; });
worker.on("message", message => console.log(JSON.stringify(message)));
worker.once("exit", status => { process.exitCode = status; });
