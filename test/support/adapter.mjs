// Emission and execution of the shared library cases on Node.
import { join } from "node:path";
import * as api from "@tsonic/javascript";
import { write } from "../../scripts/project.mjs";

const { caseFolder } = await import(new URL("../test/cases/emitted.mjs", import.meta.resolve("@tsonic/host/build")));

// A task gives its outcome to one receiver.
const outcome = value => typeof value?.take !== "function" ? value
    : new Promise((resolve, reject) => value.take(({ ok, value: result }) => ok ? resolve(result) : reject(result)));

export function links(program, options) {
    if (api.externals(program).some(({ id }) => id === "turn#later")) {
        api.linkFunction(options, "turn#later", "function", "node:timers/promises", "named", "setImmediate");
        api.linkValue(options, "task", 1);
        api.linkValue(options, "same", 0);
    }
}

export async function emit(program, root, names) {
    const options = api.createOptions(false);
    for (const name of names) api.selectName(options, root, name);
    links(program, options);
    const { project, diagnostic, internal } = api.emitJavaScript(program, options);
    if (diagnostic !== null) return { failed: diagnostic.code + " " + diagnostic.message + (internal ? ": " + internal.cause.message : "") };
    const folder = join(await caseFolder(), "out");
    await write(folder, project, { runtime: "dist/runtime" });
    return { folder, exports: project.exports, outcome };
}
