import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { casesOf, execute, exercise } from "./command/cases.mjs";
import { treeOf } from "./command/tree.mjs";

const host = fileURLToPath(import.meta.resolve("@tsonic/host/build")).replace(/bootstrap\/build\.mjs$/, "");
const contract = join(process.env.TSONIC_COMMAND ?? join(host, "command"), "contract");
await mkdir(".temp", { recursive: true });
const folder = await mkdtemp(resolve(".temp/command-")), program = join(folder, "program/start.mjs");
execFileSync(process.execPath, [join(host, "scripts/frontend-project.mjs"), join(folder, "input")]);
execFileSync(process.execPath, ["scripts/build-command.mjs", join(folder, "input"), join(contract, ".."), join(folder, "program"), "test/command/main.ts"], { stdio: "inherit" });

for (const file of (await readdir(contract)).filter(name => name.endsWith(".txt")).sort()) {
    const cases = casesOf(await readFile(join(contract, file), "utf8"));
    test("the cases of " + file, { concurrency: 6 }, async context => {
        await Promise.all(cases.map((row, number) => context.test(row.title, () =>
            exercise(program, row, join(folder, file + "-" + number), (actual, expected, what) => assert.deepEqual(actual, expected, what)))));
    });
}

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
