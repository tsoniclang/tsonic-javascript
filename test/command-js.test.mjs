import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { commandPackage } from "../scripts/command-package.mjs";
import { casesOf, execute, exercise } from "./command/cases.mjs";
import { treeOf } from "./command/tree.mjs";

// The command `tsonic-js` itself, with packages, native files and Node.
const host = fileURLToPath(import.meta.resolve("@tsonic/host/build")).replace(/bootstrap\/build\.mjs$/, "");
const command = process.env.TSONIC_COMMAND ?? join(host, "command"), contract = "test/command/js";
await mkdir(".temp", { recursive: true });
const folder = await mkdtemp(resolve(".temp/command-js-")), input = join(folder, "input"), program = join(folder, "program/start.mjs");
execFileSync(process.execPath, [join(host, "scripts/frontend-project.mjs"), input]);
execFileSync(process.execPath, ["scripts/build-command.mjs", input, command, join(folder, "program")], { stdio: "inherit" });

for (const file of (await readdir(contract)).sort()) {
    const cases = casesOf(await readFile(join(contract, file), "utf8"));
    test("the cases of " + file, { concurrency: 4 }, async context => {
        await Promise.all(cases.map((row, number) => context.test(row.title, () =>
            exercise(program, row, join(folder, file + "-" + number), (actual, expected, what) => assert.deepEqual(actual, expected, what)))));
    });
}

test("the command builds itself, and the result builds the same", async () => {
    const whole = join(folder, "whole"), made = join(whole, "out/js");
    await commandPackage(input, command, whole);
    const written = { code: 0, out: "Wrote out/js\nStart it with: node out/js/start.mjs\n", error: "" };
    assert.deepEqual(await execute(program, ["build"], whole), written);
    // The output has relative paths, so the first result moves to a folder at the same depth.
    await rename(made, join(whole, "out/first"));
    assert.deepEqual(await execute(join(whole, "out/first/start.mjs"), ["build"], whole), written);
    const first = await treeOf(join(whole, "out/first")), second = await treeOf(made);
    assert.deepEqual(Object.keys(second), Object.keys(first));
    assert.ok(Object.keys(first).length > 500);
    assert.deepEqual(Object.keys(first).filter(path => first[path] !== second[path]), []);
});
