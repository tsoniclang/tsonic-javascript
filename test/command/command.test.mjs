import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import * as api from "@tsonic/javascript";
import { firstCommand, startText } from "../../scripts/first-command.mjs";

const shared = path => import(new URL("../test/cases/command/" + path, import.meta.resolve("@tsonic/host/build")));
const { checkContract, write } = await shared("contract.mjs");
const { launch } = await shared("cases.mjs");
await mkdir(".temp", { recursive: true });
const folder = await mkdtemp(resolve(".temp/command-")), program = join(folder, "program/start.mjs");
const parts = { exports: { "backend/test/command/main.ts": ["main"] }, further: ["test/command/main.ts"] };
await writeFile(program, startText(await firstCommand(api, join(folder, "program"), join(folder, "program"), parts), "."));

await checkContract((cwd, words, options) => launch(process.execPath, [program], cwd, words, options), folder);

test("the first build names the files of its library as Node finds them", async () => {
    const node = "node_modules/@tsonic/node-js", start = join(folder, "first"), named = "@tsonic/node-js/src/";
    // The library as a link, as a folder, and in a place where Node does not look.
    for (const [place, installed, from] of [["link", "link", named], ["copy", "copy", named], ["none", "copy", "../../copy/node_modules/" + named]]) {
        const at = join(start, place), library = join(start, installed, node);
        await mkdir(join(at, "node_modules/@tsonic"), { recursive: true });
        if (place === "link") await symlink(resolve(node), library);
        if (place === "copy") {
            // A developer checkout can contain test clients that link straight back to it. Install the files of the package.
            const { files } = JSON.parse(await readFile(join(node, "package.json"), "utf8"));
            for (const path of ["package.json", ...files]) await cp(join(node, path), join(library, path), { recursive: true });
        }
        // Above the last place there is the library of this repository.
        if (place === "none") await write(at, { [node + "/package.json"]: '{ "name": "@tsonic/node-js", "version": "0.0.0" }' });
        await firstCommand(api, at + "/out", at + "/out", { ...parts, installed: library });
        const { bindings } = JSON.parse(await readFile(join(at, "out/manifest.json"), "utf8"));
        const names = bindings.map(row => row.specifier).filter(name => name.includes("node-js/"));
        assert.ok(names.length > 0);
        const { resolve: found } = createRequire(join(at, "out/main.js"));
        for (const name of names) {
            assert.ok(name.startsWith(from), name);
            assert.equal(await realpath(found(name)), await realpath(join(library, "src", name.slice(from.length))));
        }
    }
});

test("the options of the process that builds do not decide the name of a native file", async () => {
    const at = join(folder, "conditions"), ways = { special: "./b.mjs", default: "./a.mjs" };
    await write(at, {
        "node_modules/acme/package.json": JSON.stringify({ name: "acme", version: "1.0.0", exports: { "./a.mjs": ways, "./b.mjs": ways } }),
        "node_modules/acme/a.mjs": 'throw new Error("run");\n', "node_modules/acme/b.mjs": "",
        "ask.mjs": `import { named } from ${JSON.stringify(pathToFileURL(resolve("command/reader.mjs")).href)};
            console.log(named("out/js", ["a", "b"].map(name => "node_modules/acme/" + name + ".mjs")).join(" "));`,
    });
    const { code, output: out, errors: error } = await launch(process.execPath, [join(at, "ask.mjs")], at, [], {
        before: ["--conditions=special"], env: { ...process.env, NODE_OPTIONS: "--conditions=special" },
    });
    assert.deepEqual({ code, out, error }, { code: 0, out: "acme/a.mjs ../../node_modules/acme/b.mjs\n", error: "" });
});
