import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";

// Random bodies of protected regions. The other opinion about what they do is an interpreter of the frontend's tests.
const tests = new URL("../test/", import.meta.resolve("@tsonic/host/build"));
const [{ build }, { caseFolder }, { projectOf }, { modes, programs }] =
    await Promise.all(["cases/current.mjs", "cases/emitted.mjs", "cases/read.mjs", "escapes/bodies.mjs"].map(name => import(new URL(name, tests))));

// More of them on demand: COUNT=5000 SEED=2 node --test test/bodies.test.mjs
const count = Number(process.env.COUNT ?? 250), seed = Number(process.env.SEED ?? 1);

function finished(value) {
    return typeof value?.take !== "function" ? value
        : new Promise((give, fail) => value.take(outcome => outcome.ok ? give(outcome.value) : fail(outcome.value)));
}

for (const mode of modes) test(`random bodies: ${mode}`, async () => {
    const wrong = [];
    let ran = 0;
    for (const { name, source, wanted } of programs(count, mode, seed)) {
        const checked = api.checkSource(build(api, projectOf({ source, library: true })));
        assert.ok(checked.program, name + "\n" + source);
        const options = api.createOptions(false);
        api.selectName(options, 0, "run");
        const { project, diagnostic } = api.emitJavaScript(checked.program, options);
        assert.equal(diagnostic?.message, undefined, name);
        const folder = join(await caseFolder(), "out");
        await write(folder, project, { runtime: "dist/runtime" });
        const run = (await import(pathToFileURL(join(folder, project.exports[0].module)))).run;
        for (let way = 0; way < wanted.length; way += 1) {
            const gives = await finished(run(way));
            ran += 1;
            if (gives !== wanted[way]) wrong.push(`${name} / ${way}: ${gives} and not ${wanted[way]}\n${source}`);
        }
    }
    assert.deepEqual(wrong.slice(0, 3), [], `${wrong.length} of ${ran} runs`);
    assert.ok(ran > count);
});
