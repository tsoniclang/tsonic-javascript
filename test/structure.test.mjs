import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

test("the files of src are the ones in the design", async () => {
    const design = await readFile("docs/design/output.md", "utf8");
    const listing = design.slice(design.indexOf("    src/\n") + 9).split("\n\n")[0].split("\n");
    const written = [], planned = [], folders = [];
    for (const line of listing) {
        const top = line.match(/^ {6}([a-z]+\.ts) /)?.[1];
        if (top) { (line.endsWith("(not written yet)") ? planned : written).push(top); continue; }
        const folder = line.match(/^ {6}([a-z]+)\/ /)?.[1], file = line.match(/^ {8}([a-z0-9-]+\.(?:ts|mjs))/)?.[1];
        assert.ok(folder ?? file, "unexpected line: " + line);
        if (folder) folders.push(folder);
        else (line.endsWith("(not written yet)") ? planned : written).push(folders.at(-1) + "/" + file);
    }
    const entries = await readdir("src", { withFileTypes: true });
    const top = entries.filter(entry => !entry.isDirectory()).map(entry => entry.name);
    const files = top.concat((await Promise.all(folders.map(async folder => (await readdir("src/" + folder)).map(file => folder + "/" + file)))).flat());
    assert.deepEqual(files.filter(file => !written.includes(file)), [], "not in the design, or still marked as not written");
    assert.deepEqual(written.filter(file => !files.includes(file)), [], "in the design, but there is no such file");
    const directories = entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
    assert.deepEqual(directories.filter(name => !folders.includes(name)), [], "a folder that is not in the design");
});
