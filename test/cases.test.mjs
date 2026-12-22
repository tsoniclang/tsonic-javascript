import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as api from "@tsonic/javascript";
import { publish } from "../cli/publish.js";
import { emissionReport } from "../cli/report.js";

// The cases of the frontend belong to its repository. Their calls run there with no backend.
const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const load = name => import(new URL(name, cases));
const [{ compiler }, { caseFolder }, { judge }, { readCases }] = await Promise.all(["current.mjs", "emitted.mjs", "judge.mjs", "read.mjs"].map(load));

async function emit(program, root, names) {
    const options = api.createOptions(false);
    for (const name of names) api.selectName(options, root, name);
    const { project, diagnostic } = api.emitJavaScript(program, options);
    if (diagnostic !== null) return { failed: emissionReport(diagnostic) };
    const folder = join(await caseFolder(), "out");
    await publish(folder, project, { source: fileURLToPath(new URL("../src/runtime/", import.meta.url)) });
    return { folder, exports: project.exports };
}

test("the output of every case that the frontend accepts as written gives the results of its calls", async () => {
    const agreed = new Set((await readFile(new URL("agreed.txt", cases), "utf8")).split("\n"));
    const current = compiler(api, emit), wrong = [];
    let ran = 0;
    for (const { name, content } of await readCases()) {
        if (content.calls === undefined || !agreed.has(name)) continue;
        const { result, differences, called } = await judge(current, content);
        if (called) ran += 1;
        if (result !== "agrees" || !called) wrong.push(name + " " + result + " " + differences.join("; "));
    }
    assert.deepEqual(wrong, []);
    assert.ok(ran > 0);
});
