import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";
import { parsed } from "./output/shape.mjs";

// The cases of the frontend belong to its repository. Their calls run there with no backend.
const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const load = name => import(new URL(name, cases));
const [{ addedTo, takes }, { build, compiler }, { caseFolder }, { judge }, { projectOf, readCases }] = await Promise.all(["added.mjs", "current.mjs", "emitted.mjs", "judge.mjs", "read.mjs"].map(load));

// A task gives its outcome to one receiver.
const outcome = value => typeof value?.take !== "function" ? value
    : new Promise((resolve, reject) => value.take(({ ok, value: result }) => ok ? resolve(result) : reject(result)));

async function emit(program, root, names) {
    const options = api.createOptions(false);
    for (const name of names) api.selectName(options, root, name);
    const { project, diagnostic, internal } = api.emitJavaScript(program, options);
    if (diagnostic !== null) return { failed: diagnostic.code + " " + diagnostic.message + (internal ? ": " + internal.cause.message : "") };
    const folder = join(await caseFolder(), "out");
    await write(folder, project, { runtime: "dist/runtime" });
    return { folder, exports: project.exports, outcome };
}

async function callAll(current, cases) {
    const wrong = [];
    let ran = 0;
    for (const { name, content } of cases) {
        const { result, differences, called } = await judge(current, content);
        if (called) ran += 1;
        if (result !== "agrees" || !called) wrong.push(name + " " + result + " " + differences.join("; "));
    }
    assert.deepEqual(wrong, []);
    assert.ok(ran > 0);
}

const called = (await readCases()).filter(({ content }) => content.calls !== undefined);

test("the output of every case that the frontend accepts as written gives the results of its calls", () => callAll(compiler(api, emit), called));

// STEP=1 takes all cases, and FIRST other ones.
test("a case with a text added gives the same results", () => {
    const step = Number(process.env.STEP ?? 9), first = Number(process.env.FIRST ?? 0);
    return callAll(addedTo(compiler(api, emit)), called.filter(({ content }) => takes(content)).filter((_, at) => at % step === first));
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
    const refused = /^(?:JS_NAME|JS_ROOT|JS_PROVIDER Synchronous mutex)/, wrong = [];
    let emitted = 0;
    for (const { name, content } of await readCases()) {
        const row = content.accepted !== undefined ? opened(content) : null;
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
