// Rebuild through emitted entries alone. Never load a seed package here.
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compile } from "./compiler-project.mjs";

const combined = process.argv[4] === "--target";
const rebuild = combined && process.argv.length === 6;
if (!rebuild && process.argv.length !== (combined ? 5 : 4)) {
    throw new Error("Usage: node scripts/check-frontend.mjs INPUT EMITTED [--target [NEW_OUTPUT]]");
}
const directory = resolve(process.argv[3]);
let runtime;
if (rebuild) {
    const { identity, platformFiles, verifyImport } = await import("./platform-files.mjs");
    const spec = JSON.parse(await readFile(join(process.argv[2], "project.json"), "utf8"));
    const reviewed = identity(spec.modules);
    await platformFiles(directory, false);
    runtime = { directory, evidence: await verifyImport(directory, reviewed) };
}
const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
const api = Object.create(null);
for (const { module, name, parameters, result } of manifest.entries) {
    if (!/^module[0-9]+\.mjs$/.test(module) || result !== "Direct" || parameters.some(p => p !== "Direct")) {
        throw new Error("Unexpected compiler entry convention " + name);
    }
    const unit = await import(pathToFileURL(join(directory, module)));
    if (Object.hasOwn(api, name) || typeof unit[name] !== "function") throw new Error("Invalid compiler export " + name);
    api[name] = unit[name];
}
await compile(api, resolve(process.argv[2]), combined, runtime, process.argv[5]);
