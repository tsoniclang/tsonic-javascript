import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";

// The frontend checks these programs. Here the output counts what is made and what ends.
const tests = new URL("../test/", import.meta.resolve("@tsonic/host/build"));
const [{ build }, { caseFolder }, { projectOf }, { endedOnce, programs }] =
    await Promise.all(["cases/current.mjs", "cases/emitted.mjs", "cases/read.mjs", "escapes/known-arms.mjs"].map(name => import(new URL(name, tests))));

// As many as the frontend checks.
const count = 4000;

test("a union with an arm that has to be finished loses no value, and releases none twice", async () => {
    const wrong = [];
    let ran = 0;
    for (const { name, source, wrong: refused, ways } of programs(count)) {
        if (refused) continue;
        const checked = api.checkSource(build(api, projectOf({ source, library: true })));
        assert.ok(checked.program, name);
        const options = api.createOptions(false);
        api.selectName(options, 0, "run");
        const { project, diagnostic } = api.emitJavaScript(checked.program, options);
        assert.equal(diagnostic?.message, undefined, name);
        const folder = join(await caseFolder(), "out");
        await write(folder, project, { runtime: "dist/runtime" });
        const run = (await import(pathToFileURL(join(folder, project.exports[0].module)))).run;
        for (let way = 0; way < ways; way += 1) {
            const made = run(way);
            ran += 1;
            if (!endedOnce(made)) wrong.push(`${name} / ${way}: ${made}`);
        }
    }
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${ran} runs`);
    assert.ok(ran > count);
});
