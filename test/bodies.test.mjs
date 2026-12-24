import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";

// The frontend checks these bodies, and the judge says what they do. Here the output does it. The number that a program gives has the
// order of everything that is finished and released in it.
const tests = new URL("../test/", import.meta.resolve("@tsonic/host/build"));
const [{ build }, { callAll, caseFolder }, { projectOf }, { least, programs }, { judge }] =
    await Promise.all(["cases/current.mjs", "cases/emitted.mjs", "cases/read.mjs", "escapes/bodies.mjs", "escapes/judge.mjs"].map(name => import(new URL(name, tests))));

// COUNT and SEED choose other bodies.
const [count, seed] = [Number(process.env.COUNT ?? 1000), Number(process.env.SEED ?? 1)];
const outcome = value => typeof value?.take !== "function" ? value
    : new Promise((resolve, reject) => value.take(({ ok, value: given }) => ok ? resolve(given) : reject(given)));

// The first input for which the output does something else, null if there is none, and undefined if the program is refused.
async function different({ source, ways }) {
    const checked = api.checkSource(build(api, projectOf({ source, library: true })));
    if (!checked.program) return undefined;
    const options = api.createOptions(false);
    api.selectName(options, 0, "run");
    const { project, diagnostic } = api.emitJavaScript(checked.program, options);
    if (diagnostic) return diagnostic.message;
    const folder = join(await caseFolder(), "out");
    await write(folder, project, { runtime: "dist/runtime" });
    const { calls } = await callAll({ folder, exports: project.exports, outcome }, Array.from({ length: ways }, (_, way) => ({ call: "run", with: [way] })));
    const { gives } = judge(source, ways), way = gives.findIndex((right, at) => JSON.stringify(right) !== JSON.stringify(calls[at]));
    return way < 0 ? null : `run(${way}) is ${JSON.stringify(calls[way])}, and not ${JSON.stringify(gives[way])}`;
}

test("a body finishes and releases each value once, in the order of the language", async () => {
    const failed = [];
    let ran = 0;
    for (const program of programs(count, seed)) {
        const found = await different(program);
        if (found === undefined) continue;
        ran += 1;
        if (found === null) continue;
        const small = await least(program, async next => { try { return await different(next) ?? false; } catch { return false; } });
        failed.push(`${program.name}: ${await different(small)}\n${small.source}`);
    }
    assert.deepEqual(failed.slice(0, 5), [], `${failed.length} of ${ran} bodies`);
    assert.ok(ran > count / 2, String(ran));
});
