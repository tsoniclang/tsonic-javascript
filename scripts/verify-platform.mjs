import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { identity, platformFiles } from "./platform-files.mjs";

if (process.argv.length !== 4) throw new Error("Usage: node scripts/verify-platform.mjs INPUT NEW_RUNTIME");
const source = resolve(process.argv[2]);
const directory = resolve(process.argv[3]);
const manifest = JSON.parse(await readFile(join(source, "project.json"), "utf8"));
const reviewed = identity(manifest.modules);
const files = await platformFiles(source, true);
await mkdir(directory);
await mkdir(join(directory, "platform"));
for (const [name, contents] of files) await writeFile(join(directory, name), contents, { flag: "wx" });
const child = spawnSync(process.execPath, ["--input-type=module", "-e", 'import "./platform.mjs";'], {
    cwd: directory, env: {}, encoding: "utf8", timeout: 15000
});
if (child.error || child.status !== 0 || child.stderr || child.stdout) {
    throw child.error ?? new Error("Node platform import failed " + child.stderr + child.stdout);
}
const api = await import(pathToFileURL(join(directory, "platform.mjs")));
const symbols = Object.fromEntries(Object.entries(api).map(([name, operation]) => {
    if (typeof operation !== "function") throw new Error("Non-callable platform symbol " + name);
    return [name, operation.length];
}));
const evidence = {
    ...reviewed, profile: "Node", node: process.version, arch: process.arch, platform: process.platform,
    importOnlyRun: [process.version, process.platform, process.arch, reviewed.dependencyClosure].join("/"),
    inert: true, symbols
};
await writeFile(join(directory, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n", { flag: "wx" });
console.log("Verified inert Node import", process.version, Object.keys(symbols).length, "exports", reviewed.dependencyClosure);
