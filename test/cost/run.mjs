// Compiles the measured programs, checks them with the scripts of the corpus, and measures them. Loading, timing and
// allocation counts happen on a worker of its own for both profiles.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { caseNames, readCase, selected } from "../replay/cases.mjs";
import { outcome } from "../replay/outcome.mjs";
import { translated } from "../replay/translate.mjs";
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
for (const name of selected(await caseNames(), ["cost"])) {
    const content = translated(await readCase(name));
    const root = ["loops.ts", "shared.ts", "worker.ts"].find(file => file in content.files);
    if (root === undefined) continue;
    const folder = join(work, name), found = await outcome(content, resolve(command), folder);
    assert.equal(found.result, "accepted", name);
    for (const run of found.runs) assert.equal(run.status, 0, run.error);
    const { entries, profile } = found.manifest;
    assert.ok(entries.every(entry => entry.module === entries[0].module));
    groups.push({
        label: root + (profile === "NodeWorker" ? "/worker" : "/node"), names: entries.map(entry => entry.name),
        url: pathToFileURL(join(folder, "out", entries[0].module)).href, bytes: await size(join(folder, "out")),
    });
}
assert.equal(groups.length, 4);
// 0.2.0 has no maps, so these loops have no recorded case.
const maps = join(work, "maps"), names = ["counted", "walked", "thinned", "collected"];
await mkdir(maps);
await copyFile(new URL("maps.ts", import.meta.url), join(maps, "maps.ts"));
await writeFile(join(maps, "tsonic.json"), JSON.stringify(settingsOf({ root: "maps.ts", names })));
execFileSync(process.execPath, [resolve(command), "build"], { cwd: maps });
const { entries } = JSON.parse(await readFile(join(maps, "out/manifest.json"), "utf8"));
groups.push({ label: "maps.ts/node", names, url: pathToFileURL(join(maps, "out", entries[0].module)).href, bytes: await size(join(maps, "out")) });
groups.sort((a, b) => a.label.localeCompare(b.label));
console.log(JSON.stringify({ node: process.version, v8: process.versions.v8, cpu: cpus()[0].model,
    os: process.platform, arch: process.arch, controlBytes: (await stat(new URL("control.mjs", import.meta.url))).size }));
const worker = new Worker(new URL("./measure.mjs", import.meta.url), { workerData: groups });
worker.once("error", error => { throw error; });
worker.on("message", message => console.log(JSON.stringify(message)));
worker.once("exit", status => { process.exitCode = status; });
