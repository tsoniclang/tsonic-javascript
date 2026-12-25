import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, symlink, truncate, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import * as api from "@tsonic/javascript";
import { firstCommand, startText } from "../scripts/first-command.mjs";
import { casesOf, execute, exercise } from "./command/cases.mjs";
import { treeOf } from "./command/tree.mjs";

// The command with the invented target of its contract.
const contract = fileURLToPath(new URL("../command/contract", import.meta.resolve("@tsonic/host/build")));
await mkdir(".temp", { recursive: true });
const folder = await mkdtemp(resolve(".temp/command-")), program = join(folder, "program/start.mjs");
const parts = { exports: { "backend/test/command/main.ts": ["main"] }, further: ["test/command/main.ts"] };
await writeFile(program, startText(await firstCommand(api, join(folder, "program"), join(folder, "program"), parts), "."));

for (const file of (await readdir(contract)).filter(name => name.endsWith(".txt")).sort()) {
    const cases = casesOf(await readFile(join(contract, file), "utf8"));
    test("the cases of " + file, { concurrency: 6 }, async context => {
        await Promise.all(cases.map((row, number) => context.test(row.title, () =>
            exercise(program, row, join(folder, file + "-" + number), (actual, expected, what) => assert.deepEqual(actual, expected, what)))));
    });
}

test("a report reads a source once, also if the way to a limit names it hundreds of times", async () => {
    const at = join(folder, "reads");
    await write(at, {
        "tsonic.json": sources["tsonic.json"].replace("true", "false"),
        "src/main.ts": "function even(value: uint32): boolean { return value === 0 ? true : odd(value - 1); }\nfunction odd(value: uint32): boolean { return value === 0 ? false : even(value - 1); }\nconst all = even(5000);\nexport function main(): void { if (all) return; }\n",
        "count.mjs": `import fs from "node:fs";
            import { syncBuiltinESMExports } from "node:module";
            const read = fs.readFileSync;
            let count = 0;
            fs.readFileSync = (path, ...inputs) => { if (String(path).endsWith("main.ts")) count += 1; return read(path, ...inputs); };
            syncBuiltinESMExports();
            process.on("exit", () => console.log(count + " reads"));`,
    });
    const { code, out, error } = await execute(program, ["check"], at, ["--import", pathToFileURL(join(at, "count.mjs")).href]);
    assert.equal(code, 1);
    assert.ok(error.split("\n").length > 200, error);
    // One for the check and one for the report.
    assert.equal(out, "2 reads\n");
});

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
    const { code, out, error } = await execute(join(at, "ask.mjs"), [], at, ["--conditions=special"], { ...process.env, NODE_OPTIONS: "--conditions=special" });
    assert.deepEqual({ code, out, error }, { code: 0, out: "acme/a.mjs ../../node_modules/acme/b.mjs\n", error: "" });
});

async function write(root, files) {
    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }
}

const rules = name => JSON.stringify({ [name]: { fails: false, thread: "any", requires: "nothing", inputs: [{}] } });
const sources = {
    "tsonic.json": '{ "main": "src/main.ts", "targets": { "x": { "links": true } } }',
    "src/main.ts": 'import { half } from "./native";\nexport function main(): void { half(3.0); }\n',
    "src/native.ts": "export declare function half(value: float64): float64;\n",
    "src/native.rules.json": rules("half"), "src/native.native": "native\n", "mine/a.txt": "mine\n",
};

test("a failure at any step loses neither a source nor the last complete output", { concurrency: 4 }, async context => {
    const start = join(folder, "faults"), faults = pathToFileURL(resolve("test/command/faults.mjs")).href;
    await write(join(start, "fresh"), sources);
    const user = await treeOf(join(start, "fresh"));
    await cp(join(start, "fresh"), join(start, "older"), { recursive: true });
    await write(join(start, "older/out/x"), { ".tsonic": "x\ntsonic-x 0.9.0\n", "deep/old.txt": "old\n" });
    await symlink("../../mine", join(start, "older/out/x/mine"));
    await cp(join(start, "fresh"), join(start, "done"), { recursive: true });
    assert.equal((await execute(program, ["build"], join(start, "done"))).code, 0);
    const old = await treeOf(join(start, "older/out/x")), made = await treeOf(join(start, "done/out/x"));
    assert.equal(made["native/project"], "link ../../../src");

    const attempt = async (from, mode, at) => {
        const cwd = join(start, `${from}-${mode}-${at}`);
        await cp(join(start, from), cwd, { recursive: true, verbatimSymlinks: true });
        const env = { ...process.env, FAULT_AT: String(at), FAULT_MODE: mode };
        const { code, out, error } = await execute(program, ["build"], cwd, ["--import", faults], env);
        const [now, left, part] = await Promise.all(["x", "x.old", "x.new"].map(name => treeOf(join(cwd, "out", name))));
        const before = from === "older" ? old : null, about = JSON.stringify({ from, mode, at, code, out, error });
        const all = Object.entries(await treeOf(cwd)).filter(([path]) => !path.startsWith("out/"));
        assert.deepEqual(Object.fromEntries(all), user, about);
        assert.ok([0, 3, 99].includes(code), about);
        const kept = isDeepStrictEqual(now, before), complete = isDeepStrictEqual(now, made);
        if (!kept && !complete) {
            // Only the way back can leave this, and then the older output is complete beside it.
            assert.equal(now, null, about);
            assert.deepEqual(left, old, about);
            if (code !== 99) assert.match(error, /It is complete in out\/x\.old\./, about);
        }
        if (code === 0) assert.ok(complete && left === null && part === null, about);
        if (code === 3) {
            assert.match(error, /fault in/, about);
            assert.equal(/out\/x is unchanged/.test(error), kept && (from === "older" || !/could not be moved/.test(error)), about);
            assert.equal(/The new output is complete/.test(error), complete, about);
            if (part !== null) assert.match(error, /out\/x\.new could not be removed/, about);
        }
        return code !== 0;
    };
    await Promise.all(["fresh", "older"].flatMap(from => ["one", "on", "renames", "stop"].map(mode => context.test(from + " " + mode, async () => {
        let at = 1;
        while (await attempt(from, mode, at)) at += 1;
        assert.ok(at > 8, "only " + at + " steps");
    }))));
});

test("check changes no file, and finds what build finds about the place of the output", async () => {
    const cwd = join(folder, "dry");
    await write(cwd, sources);
    // With this every call that changes a file fails.
    const env = { ...process.env, FAULT_AT: "1", FAULT_MODE: "on" }, faults = ["--import", pathToFileURL(resolve("test/command/faults.mjs")).href];
    assert.deepEqual(await execute(program, ["check"], cwd, faults, env), { code: 0, out: "Checked 2 modules\n", error: "" });
    await write(cwd, { "out/x/mine.txt": "mine\n" });
    const found = await execute(program, ["check"], cwd, faults, env);
    assert.equal(found.code, 1);
    assert.deepEqual(await execute(program, ["build"], cwd, faults, env), found);
});

test("of builds at the same time each one is complete or changes nothing", async () => {
    const cwd = join(folder, "same");
    await write(cwd, sources);
    assert.equal((await execute(program, ["build"], cwd)).code, 0);
    const expected = await treeOf(cwd);
    const results = await Promise.all(Array.from({ length: 6 }, () => execute(program, ["build"], cwd)));
    for (const { code, error } of results) assert.ok(code === 0 || /x\.new|x\.old/.test(error), error);
    assert.deepEqual(await treeOf(cwd), expected);
});

test("a file of settings has limits", { concurrency: 4 }, async context => {
    const head = '{ "main": "src/main.ts", "targets": { "x": {}, "y": { "deep": ', tail = " } } }";
    // The object of the file, that of the targets and that of y are three levels.
    const nested = levels => head + "[".repeat(levels - 3) + "]".repeat(levels - 3) + tail;
    const sized = size => (head + "1" + tail).padEnd(size, " ");
    const rows = [["64 levels", nested(64), ""], ["65 levels", nested(65), /SET01/], ["1 MiB", sized(1_048_576), ""],
        ["one byte more", sized(1_048_577), /^tsonic\.json SET01 A file of settings has at most 1 MiB\.\n$/],
        ["no UTF-8", Buffer.concat([Buffer.from(head + '"'), Buffer.from([0xff]), Buffer.from('"' + tail)]), /^tsonic\.json SET01 The file is no text in UTF-8\.\n$/]];
    await Promise.all(rows.map(([title, text, wanted], number) => context.test(title, async () => {
        const cwd = join(folder, "limits-" + number);
        await write(cwd, { "tsonic.json": text, "src/main.ts": "export function main(): void {}\n" });
        const { code, error } = await execute(program, ["check"], cwd);
        if (wanted === "") assert.deepEqual({ code, error }, { code: 0, error: "" });
        else assert.match(error, wanted);
    })));
});

test("all sources together have at most 64 MiB", async () => {
    const cwd = join(folder, "most"), main = 'import { a } from "./a";\nexport function main(): void { a(); }\n';
    await write(cwd, { "tsonic.json": '{ "main": "src/main.ts", "targets": ["x"] }', "src/main.ts": main, "src/a.ts": "" });
    // One byte more than what the other source has left. The file has a hole, and the command does not read it.
    await truncate(join(cwd, "src/a.ts"), 64 * 1024 * 1024 - main.length + 1);
    const { code, error } = await execute(program, ["check"], cwd);
    assert.deepEqual({ code, error }, { code: 1, error: "src/a.ts FILE03 With this file the sources have more than 64 MiB.\n" });
});
