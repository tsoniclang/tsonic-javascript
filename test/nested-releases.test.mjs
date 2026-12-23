import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";
import { released } from "./support/releases.mjs";

// Values inside of values, of which some fail when they are released, in a function that clears, removes, replaces or drops
// them. Every value is released once and in order, and the last error arrives. The seeds are fixed.
const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const load = name => import(new URL(name, cases));
const [{ build, outcomeOf }, { callAll, caseFolder }, { limits }] = await Promise.all(["current.mjs", "emitted.mjs", "read.mjs"].map(load));

async function run(text) {
    const module = { instance: "p", module: "entry.ts", logical: "entry.ts", path: "entry.ts", bytes: Buffer.from(text), text };
    const checked = api.checkSource(build(api, { modules: [module], roots: [["p", "entry.ts"]], library: true, maps: [], limits }));
    const { accepted, refused } = outcomeOf(api, checked);
    if (accepted === undefined) return { refused };
    const options = api.createOptions(false);
    api.selectName(options, 0, "run");
    const { project, diagnostic } = api.emitJavaScript(checked.program, options);
    if (diagnostic !== null) return { failed: diagnostic.code + " " + diagnostic.message };
    const folder = join(await caseFolder(), "out");
    await write(folder, project, { runtime: "dist/runtime" });
    return (await callAll({ folder, exports: project.exports }, [{ call: "run" }])).calls[0];
}

test("random nested values are released once and in order, also after an error", async () => {
    const wrong = [];
    let several = 0;
    for (let seed = 1; seed <= 80; seed += 1) {
        const program = released(seed), result = await run(program.text);
        if (result.gives !== program.expected) wrong.push(`${seed}: ${JSON.stringify(result)}, expected ${program.expected}\n${program.text}`);
        if (program.several) several += 1;
    }
    assert.equal(wrong.length, 0, wrong.slice(0, 2).join("\n"));
    assert.ok(several > 50, `${several} programs with several errors`);
});
