import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";

// The frontend checks these programs. Here their output counts what is made and what is released.
const tests = new URL("../test/", import.meta.resolve("@tsonic/host/build"));
const [{ build }, { caseFolder }, { projectOf }, { releasedOnce, sources }] =
    await Promise.all(["cases/current.mjs", "cases/emitted.mjs", "cases/read.mjs", "escapes/given-away.mjs"].map(name => import(new URL(name, tests))));

// All of them with EVERY=1. That takes minutes.
const every = Number(process.env.EVERY ?? 8);

test("a value that is given away, and the one that takes its place, are released exactly once", async () => {
    const wrong = [];
    let ran = 0;
    for (const { source, rows } of sources(100, every)) {
        const checked = api.checkSource(build(api, projectOf({ source, library: true })));
        assert.ok(checked.program, JSON.stringify({ limit: checked.limit, codes: checked.diagnostics?.map(row => row.code) }));
        const options = api.createOptions(false);
        for (const { call } of rows) api.selectName(options, 0, call);
        const { project, diagnostic } = api.emitJavaScript(checked.program, options);
        assert.equal(diagnostic?.message, undefined);
        const folder = join(await caseFolder(), "out");
        await write(folder, project, { runtime: "dist/runtime" });
        for (const { name, module } of project.exports) {
            const run = (await import(pathToFileURL(join(folder, module))))[name];
            for (const way of [false, true]) {
                const count = run(way);
                ran += 1;
                if (!releasedOnce(count)) wrong.push(`${rows.find(row => row.call === name).name} / ${way}: ${count}`);
            }
        }
    }
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${ran} runs`);
    assert.ok(ran > 0);
});
