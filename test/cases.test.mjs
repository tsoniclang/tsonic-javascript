import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";
import { parsed } from "./output/shape.mjs";

// The cases of the frontend belong to its repository. Their calls run there with no backend.
const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const load = name => import(new URL(name, cases));
const [{ addedTo, takes }, { compiler }, { caseFolder }, { readCases }, { calledCases, everyOutput, runCalls }] =
    await Promise.all(["added.mjs", "current.mjs", "emitted.mjs", "read.mjs", "runner.mjs"].map(load));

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

async function agrees(current, cases) {
    const { ran, wrong } = await runCalls(current, cases);
    assert.deepEqual(wrong, []);
    assert.ok(ran > 0);
}

const called = await calledCases();

test("the output of every case that the frontend accepts as written gives the results of its calls", () => agrees(compiler(api, emit), called));

// STEP=1 takes all cases, and FIRST other ones.
test("a case with a text added gives the same results", () => {
    const step = Number(process.env.STEP ?? 9), first = Number(process.env.FIRST ?? 0);
    return agrees(addedTo(compiler(api, emit)), called.filter(({ content }) => takes(content)).filter((_, at) => at % step === first));
});

test("every function of the accepted cases has an output that can be parsed", async () => {
    const refused = /^(?:JS_NAME|JS_ROOT)/;
    const { emitted, wrong } = await everyOutput(api, await readCases(), {
        emit(program, positions) {
            const options = api.createOptions(false);
            for (const position of positions) api.selectEntry(options, position);
            return api.emitJavaScript(program, options);
        },
        single: ({ diagnostic }) => diagnostic?.code === "JS_ENTRY",
        check({ project, diagnostic }) {
            if (diagnostic !== null) return refused.test(diagnostic.code + " " + diagnostic.message) ? null : diagnostic.message;
            for (const file of project.files) parsed(file.text);
            return null;
        },
    });
    assert.deepEqual(wrong, []);
    assert.ok(emitted > 0);
});
