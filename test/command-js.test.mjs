import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { commandPackage } from "../scripts/command-package.mjs";
import { startText } from "../scripts/first-command.mjs";
import { casesOf, execute, exercise } from "./command/cases.mjs";
import { treeOf } from "./command/tree.mjs";
import { command as program } from "./support/project.mjs";

// The command `tsonic-js` itself, with packages, native files and Node.
const contract = "test/command/js";
await mkdir(".temp", { recursive: true });
const folder = await mkdtemp(resolve(".temp/command-js-"));
// The word VERSION in a case is the version of this package.
const { version } = JSON.parse(await readFile("package.json", "utf8"));

for (const file of (await readdir(contract)).sort()) {
    const cases = casesOf((await readFile(join(contract, file), "utf8")).replaceAll("VERSION", version));
    test("the cases of " + file, { concurrency: 4 }, async context => {
        await Promise.all(cases.map((row, number) => context.test(row.title, () =>
            exercise(program, row, join(folder, file + "-" + number), (actual, expected, what) => assert.deepEqual(actual, expected, what)))));
    });
}

test("the command builds itself, and the result builds the same", async () => {
    const whole = join(folder, "whole"), made = join(whole, "out/js");
    await commandPackage(whole);
    const written = { code: 0, out: "Wrote out/js\n", error: "" };
    assert.deepEqual(await execute(program, ["build"], whole), written);
    // The output has relative paths, so the first result moves to a folder at the same depth.
    await rename(made, join(whole, "out/first"));
    const { entries } = JSON.parse(await readFile(join(whole, "out/first/manifest.json"), "utf8"));
    await writeFile(join(whole, "out/start.mjs"), startText(entries, "./first"));
    assert.deepEqual(await execute(join(whole, "out/start.mjs"), ["build"], whole), written);
    const first = await treeOf(join(whole, "out/first")), second = await treeOf(made);
    assert.deepEqual(Object.keys(second), Object.keys(first));
    assert.ok(Object.keys(first).length > 500);
    assert.deepEqual(Object.keys(first).filter(path => first[path] !== second[path]), []);
    // The package has the same modules. Its build writes no maps, and it names the native files and the sources of its library
    // from another folder. With the names of these sources the numbers of a tag can change.
    const plain = text => text.replace(/^\/\/# sourceMappingURL=.*\n/m, "").replace(/^(import .* from) "(?:\.\.\/.*|\.\/platform\.mjs)";$/gm, '$1 "native";')
        .replace(/^const site = .*node-js.*$/m, "const site = library;").replace(/\btag(: | === )\d+/g, "tag$1n");
    const modules = Object.keys(first).filter(path => /^module\d+\.mjs$/.test(path)), installed = await treeOf("dist/compiler");
    assert.deepEqual(Object.keys(installed).filter(path => /^module\d+\.mjs$/.test(path)), modules);
    assert.deepEqual(modules.filter(path => plain(installed[path]) !== plain(first[path])), []);
});

test("the file that starts the command is the one that a program gets", async () => {
    const at = join(folder, "start");
    await mkdir(at);
    await writeFile(join(at, "tsonic.json"), '{ "main": "main.ts", "targets": ["js"], "source": "." }');
    await writeFile(join(at, "main.ts"), "export function main(): void {}\n");
    assert.equal((await execute(program, ["build"], at)).code, 0);
    assert.equal(startText([{ name: "main", module: "module0.mjs" }], "."), await readFile(join(at, "out/js/start.mjs"), "utf8"));
});
