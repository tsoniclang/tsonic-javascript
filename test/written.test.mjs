import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { write } from "../scripts/project.mjs";
import { pairs } from "./support/written.mjs";

// Every generic function in the cases of the frontend runs with chosen types, and so does the same body with these types
// written into it. One of the types has a release that throws, which the template cannot know.
const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const load = name => import(new URL(name, cases));
const [{ build, outcomeOf }, { callAll, caseFolder }, { limits, readCases }] = await Promise.all(["current.mjs", "emitted.mjs", "read.mjs"].map(load));

const outcome = value => typeof value?.take !== "function" ? value
    : new Promise((resolve, reject) => value.take(({ ok, value: result }) => ok ? resolve(result) : reject(result)));

function check(text) {
    const module = { instance: "p", module: "entry.ts", logical: "entry.ts", path: "entry.ts", bytes: Buffer.from(text), text };
    const { program, ...rest } = api.checkSource(build(api, { modules: [module], roots: [["p", "entry.ts"]], library: true, maps: [], limits }));
    const { accepted, refused } = outcomeOf(api, { program, ...rest });
    return { program, codes: accepted ? null : refused === undefined ? ["limit"] : refused.map(row => row.code) };
}

async function run(program) {
    const options = api.createOptions(false);
    api.selectName(options, 0, "run");
    const { project, diagnostic } = api.emitJavaScript(program, options);
    if (diagnostic !== null) return { failed: diagnostic.code + " " + diagnostic.message };
    const folder = join(await caseFolder(), "out");
    await write(folder, project, { runtime: "dist/runtime" });
    return callAll({ folder, exports: project.exports, outcome }, [{ call: "run" }]);
}

// It runs until somebody stops it.
const endless = "generics/templates:generic-function-that-loops";
// Another function of the same name takes the call, or an instance has an array of another length.
const otherwise = new Set([
    "arrays/build:only-length-decided-at-specialization-8",
    "functions/slot-overloads:typed-named-constants-choose-their-1",
    "functions/slot-overloads:ordinary-string-overload-selected-independently-1",
    "functions/slot-overloads:ordinary-string-overload-selected-independently-2",
]);

test("a generic function gives the result of the same function with the types written in", async () => {
    const seen = new Set(), wrong = [];
    let equal = 0, thrown = 0;
    for (const { name, content } of await readCases()) {
        const text = Array.isArray(content.source) ? content.source.join("\n") : content.source;
        if (content.accepted === undefined || content.limits !== undefined || typeof text !== "string" || name === endless) continue;
        for (const pair of pairs(text)) {
            if (seen.has(pair.generic)) continue;
            seen.add(pair.generic);
            const generic = check(pair.generic), written = check(pair.written);
            // With written types a test whose answer is known is refused, and what is wrong for them is refused in both.
            if (written.codes !== null) continue;
            if (generic.codes !== null) {
                if (!otherwise.has(name)) wrong.push(`${name} ${pair.name} refused with ${generic.codes}`);
                continue;
            }
            const [first, second] = [JSON.stringify(await run(generic.program)), JSON.stringify(await run(written.program))];
            if (first !== second || first.includes('"failed"')) wrong.push(`${name} ${pair.name} ${first} ${second}`);
            else if (first.includes('"throws"')) thrown += 1;
            else equal += 1;
        }
    }
    assert.deepEqual(wrong, []);
    assert.ok(equal > 300 && thrown > 75, `${equal} results, ${thrown} errors`);
});
