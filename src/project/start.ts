import type { mut } from "@platform/core";
import { concat } from "../platform/format.js";
import { runtimePromiseOf } from "../runtime/catalog.js";
import { type RuntimeFiles, runtimeSpecifier } from "../runtime/files.js";
import { JavaScriptFile } from "./files.js";
import type { JavaScriptExport } from "./manifest.js";

export const startPath = "start.mjs";

// Node reads the name of a source map when it compiles a module, so the maps are switched on before the module is loaded.
// A package can name the file as its command.
const head = "#!/usr/bin/env node\nimport { setSourceMapsSupport } from \"node:module\";\n";
const maps = "setSourceMapsSupport(true, { nodeModules: true });\n";

// The file that loads the module with `main` and calls it. If `main` gives a task, the file waits for its outcome as a promise.
export function startFile(runtime: mut<RuntimeFiles>, main: JavaScriptExport, waits: boolean): JavaScriptFile {
    const loads = concat(concat("const { ", main.name), concat(concat(" } = await import(\"./", main.module), "\");\n"));
    if (!waits) return new JavaScriptFile(startPath, concat(concat(head, maps), concat(loads, concat(main.name, "();\n"))), null, "");
    runtime.use(runtimePromiseOf.file);
    const bridge = concat(concat("import { promiseOf } from \"", runtimeSpecifier(runtimePromiseOf.file)), "\";\n");
    const call = concat(concat("await promiseOf(", main.name), ", null);\n");
    return new JavaScriptFile(startPath, concat(concat(concat(head, bridge), maps), concat(loads, call)), null, "");
}
