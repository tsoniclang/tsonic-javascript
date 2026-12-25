import assert from "node:assert/strict";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { emit, links } from "../support/adapter.mjs";
import { parsed } from "../output/shape.mjs";

// The cases of the frontend belong to its repository. Their calls run there with no backend.
const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const load = name => import(new URL(name, cases));
const [{ addedTo, takes }, { compiler }, { readCases }, { calledCases, everyOutput, runCalls }] =
    await Promise.all(["added.mjs", "current.mjs", "read.mjs", "runner.mjs"].map(load));

async function agrees(current, cases) {
    const { ran, wrong } = await runCalls(current, cases);
    assert.deepEqual(wrong, []);
    assert.equal(ran, cases.length);
}

const { checkForms } = await load("evidence/check.mjs");
const called = await calledCases();

test("the output of every case that the frontend accepts as written gives the results of its calls", async t => {
    await agrees(compiler(api, emit), called);
    t.diagnostic(checkForms(called));
});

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
            links(program, options);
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

test("awaiting a completed task waits for a later turn", async () => {
    const source = [
        'import { record, notes } from "./boundary";',
        'async function step(): Task<int32> { return 9; }',
        'async function body(): Task<void> { try { record(await step()); } finally { record(7); } }',
        'export function cancel(): void { const pending = body(); record(8); }',
        'export function events(): int32[] { return notes(); }',
    ];
    const calls = [{ call: "cancel" }, { call: "events", gives: [8, 7] }];
    const row = { name: "completed task", content: { source, calls, boundary: true, library: true, accepted: true } };
    await agrees(compiler(api, emit), [row]);
});
