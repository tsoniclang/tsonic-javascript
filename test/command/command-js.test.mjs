import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { commandPackage } from "../../scripts/command-package.mjs";
import { startText } from "../../scripts/first-command.mjs";
import { unicodeError, unicodeSource } from "../support/mappings.mjs";
import { command as program } from "../support/project.mjs";

const shared = path => import(new URL("../test/cases/command/" + path, import.meta.resolve("@tsonic/host/build")));
const { casesOf, exercise, launch } = await shared("cases.mjs");
const { treeOf } = await shared("tree.mjs");
const execute = (path, words, cwd) => launch(process.execPath, [path], cwd, words);
const native = process.env.TSONIC_JS_NATIVE;
function command(cwd, words) {
    if (words[0] === "node") return launch(process.execPath, [], cwd, words.slice(1));
    return native ? launch(native, [], cwd, words) : execute(program, words, cwd);
}

// The command `tsonic-js` itself, with packages, native files and Node.
const contract = "test/command/js";
await mkdir(".temp", { recursive: true });
const folder = await mkdtemp(resolve(".temp/command-js-"));
const { version } = JSON.parse(await readFile("package.json", "utf8"));

const { checkPackages } = await shared("packages.mjs");
checkPackages(folder, {
    name: "js", version, command, platform: "package.json", next: "node out/js/start.mjs",
    created: '+ package.json\n{\n    "private": true,\n    "type": "module"\n}\n',
    files: '-- package.json\n{ "type": "module" }\n',
    start: cwd => execute("out/js/start.mjs", [], cwd),
});

for (const file of (await readdir(contract)).sort()) {
    const cases = casesOf(await readFile(join(contract, file), "utf8"));
    test("the cases of " + file, { concurrency: 4 }, async context => {
        await Promise.all(cases.map((row, number) => context.test(row.title, () =>
            exercise(command, row, join(folder, file + "-" + number)))));
    });
}

test("the printed command runs with a quoted output path", async () => {
    const at = join(folder, "quoted");
    await mkdir(join(at, "src"), { recursive: true });
    const output = "-my team's build/{target}";
    await writeFile(join(at, "package.json"), '{"type":"module"}');
    await writeFile(join(at, "src/main.ts"), "export function main(): void {}\n");
    await writeFile(join(at, "tsonic.json"), JSON.stringify({ main: "src/main.ts", targets: ["js"], output }));
    const built = await command(at, ["build"]);
    assert.equal(built.code, 0, built.errors);
    const line = built.output.trimEnd().split("\n").at(-1);
    assert.equal(line, "node './-my team'\\''s build/js/start.mjs'");
    const result = await launch("sh", ["-c"], at, [line]);
    assert.equal(result.code, 0, result.errors);
});

test("the command builds itself, and the result builds the same", async () => {
    const whole = join(folder, "whole"), made = join(whole, "out/js");
    await commandPackage(whole);
    const written = { code: 0, output: "Wrote out/js\n", errors: "" };
    // One generation alone took a minute under load. Keep the usual limit for ordinary projects.
    const build = (executable, ...prefix) => launch(executable, prefix, whole, ["build"], { timeout: 5 * 60_000 });
    assert.deepEqual(await build(process.execPath, program), written);
    if (native) {
        const reference = await treeOf(made);
        await rename(made, join(whole, "out/reference"));
        assert.deepEqual(await build(native), written);
        const generated = await treeOf(made);
        assert.deepEqual(Object.keys(generated), Object.keys(reference));
        assert.deepEqual(Object.keys(reference).filter(file => reference[file] !== generated[file]), []);
    }
    // The output has relative paths, so the first result moves to a folder at the same depth.
    await rename(made, join(whole, "out/first"));
    const { exports: entries } = JSON.parse(await readFile(join(whole, "out/first/manifest.json"), "utf8"));
    await writeFile(join(whole, "out/start.mjs"), startText(entries, "./first"));
    assert.deepEqual(await build(process.execPath, join(whole, "out/start.mjs")), written);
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
    assert.equal((await command(at, ["build"])).code, 0);
    assert.equal(startText([{ name: "main", module: "module0.mjs" }], "."), await readFile(join(at, "out/js/start.mjs"), "utf8"));
});

if (native) test("the native host needs Node only for JavaScript and identifies the requesting file", async () => {
    const at = join(folder, "without-node"), empty = join(at, "empty");
    await mkdir(join(at, "src"), { recursive: true });
    await mkdir(empty);
    const env = { ...process.env, PATH: empty };
    const run = word => launch(native, [], at, [word], { env });
    const source = join(at, "src/main.ts");
    await writeFile(join(at, "tsonic.json"), '{ "main": "src/main.ts", "targets": ["js"] }');
    await writeFile(source, unicodeSource);
    assert.deepEqual(await run("check"), await execute(program, ["check"], at));
    assert.equal((await run("build")).code, 0);
    const made = join(at, "out/js");
    const files = await treeOf(made);
    assert.equal((await execute(program, ["build"], at)).code, 0);
    assert.deepEqual(files, await treeOf(made));
    await writeFile(source, unicodeError);
    const diagnostic = await execute(program, ["check"], at);
    assert.match(diagnostic.errors, /BIND04/);
    assert.deepEqual(await run("check"), diagnostic);

    await writeFile(source, 'import { show } from "./native";\nexport function main(): void { show(1); }');
    await writeFile(join(at, "src/native.ts"), "export declare function show(value: int32): void;");
    await writeFile(join(at, "src/native.rules.json"), JSON.stringify({
        show: { fails: false, thread: "any", requires: "nothing", inputs: [{}] },
    }));
    await writeFile(join(at, "src/native.mjs"), "export function show(value) { console.log(value); }");
    const missing = await run("build");
    assert.notEqual(missing.code, 0);
    assert.match(missing.errors, /^[^\n]*native\.mjs[^\n]*node[^\n]*\n$/);
    const launcher = join(empty, "node");
    await writeFile(launcher, [
        "#!/bin/sh",
        'if [ -z "$HOME" ] || [ "$TEST_TOOLCHAIN" != "active" ]; then echo "missing environment" >&2; exit 19; fi',
        'exec "$TEST_NODE" "$@"', "",
    ].join("\n"), { mode: 0o755 });
    const toolchain = { ...env, HOME: at, TEST_NODE: process.execPath, TEST_TOOLCHAIN: "active" };
    const installed = await launch(native, [], at, ["build"], { env: toolchain });
    assert.equal(installed.code, 0, installed.errors);
});

test("a checked kernel supplies no JavaScript callable, while a shared helper still runs on the host", async () => {
    const at = join(folder, "kernels");
    await mkdir(join(at, "src"), { recursive: true });
    await writeFile(join(at, "tsonic.json"), '{ "main": "src/main.ts", "targets": ["js"] }');
    await writeFile(join(at, "src/kernel.ts"), [
        "export declare class At implements ImplicitlyCopyable { readonly index: uint32; }",
        "export declare function launch(n: uint32, fn: (at: At) => void): void;",
        "export declare function deviceOnly(value: uint32): void;",
    ].join("\n"));
    await writeFile(join(at, "src/kernel.rules.json"), JSON.stringify({
        At: { category: "value", device: true },
        launch: { thread: "program", requires: "nothing", fails: true, reenters: false, inputs: [
            {}, { escapes: "no", calls: ["during", "repeated"], accepts: "kernel" },
        ] },
        deviceOnly: { thread: "any", requires: "nothing", fails: false, reenters: false, inputs: [{}], device: true },
    }));
    // There is deliberately no host implementation of deviceOnly.
    await writeFile(join(at, "src/kernel.mjs"), [
        "export function launch(n, fn) {",
        "    if (fn !== null) throw new Error('kernel escaped');",
        "    console.log(n);",
        "}",
    ].join("\n"));
    await writeFile(join(at, "src/main.ts"), [
        'import { type At, launch, deviceOnly } from "./kernel";',
        "function double(n: uint32): uint32 { return n * 2; }",
        "function named(at: At): void { deviceOnly(double(at.index)); }",
        "function forward(fn: (at: At) => void): void { launch(1, fn); }",
        "export function main(): void {",
        "    const offset: uint32 = double(3);",
        "    forward(named);",
        "    launch(offset, at => { deviceOnly(double(at.index) + offset); });",
        "}",
    ].join("\n"));
    const result = await command(at, ["build"]);
    assert.equal(result.code, 0, result.errors);
    const output = await treeOf(join(at, "out/js"));
    for (const [name, contents] of Object.entries(output)) if (name.endsWith(".mjs")) assert.doesNotMatch(contents, /deviceOnly/);
    assert.deepEqual(await execute("out/js/start.mjs", [], at), { code: 0, output: "1\n6\n", errors: "" });
});
