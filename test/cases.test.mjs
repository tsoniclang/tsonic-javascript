import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as api from "@tsonic/javascript";
import { publish } from "../cli/publish.js";
import { emissionReport } from "../cli/report.js";
import { parsed } from "./output/shape.mjs";

// The cases of the frontend belong to its repository. Their calls run there with no backend.
const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const load = name => import(new URL(name, cases));
const [{ build, compiler }, { caseFolder }, { judge }, { projectOf, readCases }] = await Promise.all(["current.mjs", "emitted.mjs", "judge.mjs", "read.mjs"].map(load));

async function emit(program, root, names) {
    const options = api.createOptions(false);
    for (const name of names) api.selectName(options, root, name);
    const emission = api.emitJavaScript(program, options), { project, diagnostic } = emission;
    if (diagnostic !== null) return { failed: emissionReport(emission) };
    const folder = join(await caseFolder(), "out");
    await publish(folder, project, { source: fileURLToPath(new URL("../dist/runtime/", import.meta.url)) });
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

// The same source as a library in which every function is exported.
function opened(content) {
    const open = text => text.replace(/(^|[};] ?)(?=(?:async )?function[* ])/gm, "$1export ");
    const { source } = content;
    if (typeof source === "string") return { ...content, source: open(source), library: true };
    return Array.isArray(source) ? { ...content, source: source.map(open), library: true } : null;
}

// The entries as one output, or each in its own if code outside cannot call one of them.
function* emissions(program, positions) {
    const options = api.createOptions(false);
    for (const position of positions) api.selectEntry(options, position);
    const emission = api.emitJavaScript(program, options);
    if (emission.diagnostic?.code !== "JS_ENTRY") yield emission;
    else if (positions.length > 1) for (const position of positions) yield* emissions(program, [position]);
}

test("every function of the accepted cases has an output that can be parsed", async () => {
    const agreed = new Set((await readFile(new URL("agreed.txt", cases), "utf8")).split("\n"));
    const refused = /^(?:JS_NAME|JS_ROOT|JS_PROVIDER Synchronous mutex)/, wrong = [];
    let emitted = 0;
    for (const { name, content } of await readCases()) {
        const row = agreed.has(name) && content.accepted !== undefined ? opened(content) : null;
        if (row === null) continue;
        try {
            const { program } = api.checkSource(build(api, projectOf(row)));
            if (program === null) continue;
            for (const { project, diagnostic } of emissions(program, [...api.programEntries(program).keys()])) {
                if (diagnostic === null) for (const file of project.files) parsed(file.text);
                else if (!refused.test(diagnostic.code + " " + diagnostic.message)) wrong.push(name + " " + diagnostic.message);
            }
            emitted += 1;
        } catch (error) { wrong.push(name + " " + error.message); }
    }
    assert.deepEqual(wrong, []);
    assert.ok(emitted > 0);
});
