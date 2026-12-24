import { join } from "node:path";
import * as api from "@tsonic/javascript";
import { write } from "../../scripts/project.mjs";

// Compiles the text of one module and calls its function `run`: `{ gives }`, `{ refused }` or `{ failed }`.
const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const load = name => import(new URL(name, cases));
const [{ build, outcomeOf }, { callAll, caseFolder }, { limits }] = await Promise.all(["current.mjs", "emitted.mjs", "read.mjs"].map(load));

// A task gives its result to a receiver.
function outcome(value) {
    if (typeof value?.take !== "function") return value;
    return new Promise((resolve, reject) => value.take(({ ok, value: result }) => ok ? resolve(result) : reject(result)));
}

export async function runText(text) {
    const module = { instance: "p", module: "entry.ts", logical: "entry.ts", path: "entry.ts", bytes: Buffer.from(text), text };
    const checked = api.checkSource(build(api, { modules: [module], roots: [["p", "entry.ts"]], library: true, maps: [], limits }));
    const { accepted, refused, ...rest } = outcomeOf(api, checked);
    if (accepted === undefined) return { refused, ...rest };
    const options = api.createOptions(false);
    api.selectName(options, 0, "run");
    const { project, diagnostic } = api.emitJavaScript(checked.program, options);
    if (diagnostic !== null) return { failed: diagnostic.code + " " + diagnostic.message };
    const folder = join(await caseFolder(), "out");
    await write(folder, project, { runtime: "dist/runtime" });
    return (await callAll({ folder, exports: project.exports, outcome }, [{ call: "run" }])).calls[0];
}
