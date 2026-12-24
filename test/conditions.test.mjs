import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";

// The frontend says on which way of a condition nothing is owed. Here the programs that rely on it run with each member, and count
// what is made and what ends.
const tests = new URL("../test/", import.meta.resolve("@tsonic/host/build"));
const [{ build }, { caseFolder }, { projectOf }, { programs, small }, { writes }] =
    await Promise.all(["cases/current.mjs", "cases/emitted.mjs", "cases/read.mjs", "escapes/conditions.mjs", "escapes/writes.mjs"].map(name => import(new URL(name, tests))));

// All conditions with up to three tests: STEP=1 COUNT=5000 node --test test/conditions.test.mjs
const step = Number(process.env.STEP ?? 97), count = Number(process.env.COUNT ?? 400), first = Number(process.env.FIRST ?? 0);

async function wrongRuns(rows) {
    const wrong = [];
    let ran = 0;
    for (const { name, duty } of rows) {
        const checked = api.checkSource(build(api, projectOf({ source: duty, library: true })));
        if (!checked.program) continue;
        const options = api.createOptions(false);
        api.selectName(options, 0, "run");
        const { project, diagnostic } = api.emitJavaScript(checked.program, options);
        assert.equal(diagnostic?.message, undefined, name);
        const folder = join(await caseFolder(), "out");
        await write(folder, project, { runtime: "dist/runtime" });
        const lost = (await import(pathToFileURL(join(folder, project.exports[0].module)))).run();
        ran += 1;
        if (lost !== 0) wrong.push(`${name}: ${lost} of the runs`);
    }
    return { wrong, ran };
}

test("nothing is lost on a way of a condition that owes nothing", async () => {
    const { wrong, ran } = await wrongRuns(programs(count));
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${ran}`);
    assert.ok(ran > count / 8);
});

test("nor with any condition of up to three tests", async () => {
    const { wrong, ran } = await wrongRuns(small(step, first));
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${ran}`);
    assert.ok(ran > 0);
});

test("nor by a write behind a condition, with a change in between", async () => {
    const { wrong, ran } = await wrongRuns(writes(count * 2, 1 + first));
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${ran}`);
    assert.ok(ran > count / 8);
});
