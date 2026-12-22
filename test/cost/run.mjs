// Use files that have already passed correctness checks. Loading, timing and
// allocation counts happen on a dedicated worker for both library profiles.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { cpus } from "node:os";

const [cases, replay = cases] = process.argv.slice(2);
if (!cases) throw new Error("Usage: node test/cost/run.mjs RECORDED_PROJECTS [REBUILT_PROJECTS]");
const groups = [];
for (const name of readdirSync(cases).sort()) {
    const path = join(cases, name, "case.json");
    if (!existsSync(path)) continue;
    const info = JSON.parse(readFileSync(path, "utf8"));
    if (!["loops.ts","shared.ts","worker.ts"].includes(info.root)) continue;
    const directory = resolve(replay, name, "out");
    const {entries} = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
    const files = [...new Set(entries.map(entry => entry.module))];
    assert.equal(files.length, 1);
    const module = join(directory, files[0]);
    const label = info.root + (info.worker ? "/worker" : "/node");
    groups.push({label, url:pathToFileURL(module).href, bytes:statSync(module).size, names:info.names});
}
assert.equal(groups.length, 4);
groups.sort((a,b) => a.label.localeCompare(b.label));
console.log(JSON.stringify({node:process.version, v8:process.versions.v8, cpu:cpus()[0].model,
    os:process.platform, arch:process.arch, controlBytes:statSync(new URL("control.mjs",import.meta.url)).size}));
const worker = new Worker(new URL("./measure.mjs",import.meta.url), {workerData:groups});
worker.once("error", error => { throw error; });
worker.on("message", message => console.log(JSON.stringify(message)));
worker.once("exit", status => { process.exitCode = status; });
