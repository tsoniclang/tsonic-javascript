import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";

// The frontend checks that both programs of a pair are accepted or refused. Here both run. What they give has the order of all
// releases in it. It is compared with the model of the language, so an error that both have in common is found as well.
const tests = new URL("../test/", import.meta.resolve("@tsonic/host/build"));
const [{ build }, { callAll, caseFolder }, { projectOf }, { programs: led }, { programs: shapes }, { programs: openWays }, { programs: results }, { modelled }] =
    await Promise.all(["cases/current.mjs", "cases/emitted.mjs", "cases/read.mjs", "escapes/led.mjs", "escapes/open-shapes.mjs", "escapes/open-ways.mjs", "escapes/results.mjs", "escapes/model.mjs"]
        .map(name => import(new URL(name, tests))));

// All of them with EVERY=1. That takes many minutes. FROM is below EVERY and says which ones a run takes.
const some = usual => [Number(process.env.EVERY ?? usual), Number(process.env.FROM ?? 0)];

const outcome = value => typeof value?.take !== "function" ? value
    : new Promise((resolve, reject) => value.take(({ ok, value: given }) => ok ? resolve(given) : reject(given)));

// What `run` gives for each list of inputs, or null if the program is refused.
async function run(source, inputs) {
    const checked = api.checkSource(build(api, projectOf({ source, library: true })));
    if (!checked.program) {
        assert.ok(checked.diagnostics, JSON.stringify(checked.limit));
        return null;
    }
    const options = api.createOptions(false);
    api.selectName(options, 0, "run");
    const { project, diagnostic } = api.emitJavaScript(checked.program, options);
    assert.equal(diagnostic?.message, undefined);
    const folder = join(await caseFolder(), "out");
    await write(folder, project, { runtime: "dist/runtime" });
    const { calls } = await callAll({ folder, exports: project.exports, outcome }, inputs.map(given => ({ call: "run", with: given })));
    return JSON.stringify(calls);
}

// All of them are right.
test("each of several results that nobody gets is released once, before what its error leads to", async () => {
    const wrong = [];
    let count = 0;
    for (const { name, text } of results(...some(37))) {
        const found = await run(text, [[0], [1]]), right = JSON.stringify([0, 1].map(given => modelled(text, "run", [given])));
        if (found !== right) wrong.push(`${name}: ${found}, and not ${right}`);
        count += 1;
    }
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${count} programs`);
    if (process.env.EVERY === undefined) assert.ok(count > 400, String(count));
});

async function same(programs, texts, inputs, least) {
    const wrong = [];
    let ran = 0;
    for (const row of programs) {
        const [first, second] = texts(row), one = await run(first, inputs);
        // The frontend compares the findings.
        if (one === null) continue;
        const other = await run(second, inputs), right = JSON.stringify(inputs.map(given => modelled(first, "run", given)));
        if (one !== right || other !== right) wrong.push(`${row.name}: ${one} and ${other}, and not ${right}`);
        ran += 1;
    }
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} of ${ran} pairs`);
    if (process.env.EVERY === undefined) assert.ok(ran > least, String(ran));
}

function* runnable(programs) { for (const row of programs) if (row.runs) yield row; }

test("what a failed release leads to does the same as what an error of the source leads to", () =>
    same(runnable(led(...some(61))), row => [row.released, row.thrown], [[]], 400));

test("an instance does the same as the function with its types written into it, whatever the error of one type leads to", () =>
    same(openWays(...some(397)), row => [row.generic, row.written], [[0], [5]], 100));

test("the same for constructors, results that wait, arrows, sequences, tasks and loans", () =>
    same(shapes(...some(4)), row => [row.generic, row.written], [[0], [5]], 400));
