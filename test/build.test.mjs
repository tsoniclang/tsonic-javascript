import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { run } from "./support/project.mjs";

const driver = resolve("dist/driver.js"), main = (...imports) => imports.join("\n") + "\nexport function main(): void {}\n";
const one = "export function one(): int32 { return 1; }\n";
mkdirSync(".temp", { recursive: true });

function folder(settings, files) {
    const made = mkdtempSync(resolve(".temp/build-"));
    for (const [path, content] of Object.entries({ "package.json": { type: "module" }, "tsonic.json": settings, ...files })) {
        mkdirSync(dirname(join(made, path)), { recursive: true });
        writeFileSync(join(made, path), typeof content === "string" ? content : JSON.stringify(content));
    }
    return made;
}
const build = (at, ...options) => run(at, [driver, "build", ...options]).stdout;
const refused = (at, ...options) => run(at, [driver, "build", ...options], { status: 1 }).stderr;
const program = { main: "src/main.ts", targets: ["js"] };

test("a build writes the program to the folder of its target, and replaces an earlier build", () => {
    const at = folder(program, { "src/main.ts": main('import { one } from "./a.ts";'), "src/a.ts": one });
    assert.match(build(at), /out\/js\/start\.mjs/);
    run(at, ["out/js/start.mjs"]);
    writeFileSync(join(at, "out/js/old.mjs"), "");
    build(at);
    assert.equal(existsSync(join(at, "out/js/old.mjs")), false);
    assert.deepEqual(readdirSync(join(at, "out")), ["js"], "nothing else is left");
    // A build with a finding leaves the earlier output.
    const before = readFileSync(join(at, "out/js/manifest.json"), "utf8");
    writeFileSync(join(at, "src/a.ts"), "export function two(): int32 { return 1; }\n");
    assert.match(refused(at), /LINK03/);
    assert.equal(readFileSync(join(at, "out/js/manifest.json"), "utf8"), before);
    const { profile } = JSON.parse(before);
    writeFileSync(join(at, "src/a.ts"), one);
    build(at, "--worker");
    assert.notEqual(JSON.parse(readFileSync(join(at, "out/js/manifest.json"), "utf8")).profile, profile);
});

test("a folder that is not the output of a build is not touched", () => {
    const at = folder(program, { "src/main.ts": main(), "out/js/notes.txt": "mine", "other/manifest.json": { profile: 1 } });
    assert.match(refused(at), /This folder is not the output of a build: .*out\/js/);
    assert.equal(readFileSync(join(at, "out/js/notes.txt"), "utf8"), "mine");
    writeFileSync(join(at, "tsonic.json"), JSON.stringify({ ...program, output: "other" }));
    assert.match(refused(at), /not the output of a build/);
});

test("the settings can name the output for all targets or for one", () => {
    const files = { "src/main.ts": main() };
    for (const [settings, place] of [[{ output: "made" }, "made"], [{ output: "made/{target}/x" }, "made/js/x"], [{ output: "made", targets: { js: { output: "own" }, cil: { project: "a" } } }, "own"]]) {
        const at = folder({ ...program, ...settings }, files);
        build(at);
        assert.ok(existsSync(join(at, place, "manifest.json")), place);
    }
    assert.match(refused(folder({ ...program, targets: { js: { project: "a" } } }, files)), /Unknown field targets\.js\.project/);
    assert.match(refused(folder({ ...program, ambient: ["js:globals"] }, files)), /Ambient modules are not supported yet: js:globals/);
    assert.match(refused(folder({ ...program, native: "{target}/{path}" }, files)), /native files is not supported yet/);
    assert.match(refused(folder(program, files), "src/main.ts"), /^Usage: tsonic-js build/);
    assert.match(run(folder(program, files), [driver, "build", "--out", "x"], { status: 1 }).stderr, /^Usage: tsonic-js build/);
});

test("without tsonic.json there is nothing to build", () => {
    const at = mkdtempSync(resolve(".temp/build-"));
    assert.match(refused(at), /There is no tsonic\.json in /);
});

test("a build of a library checks every module that exists for the target and writes nothing", () => {
    const files = { "src/index.ts": one, "src/deep/b.js.ts": one, "src/deep/c.cil.ts": "this is for another target", "src/.old/d.ts": "no", "src/node_modules/e/f.ts": "no" };
    const at = folder({ name: "acme", targets: ["js", "cil"] }, files);
    assert.equal(build(at), "Checked 2 modules\n");
    assert.equal(existsSync(join(at, "out")), false);
    writeFileSync(join(at, "src/deep/b.js.ts"), "export function one(): int32 { return true; }\n");
    assert.match(refused(at), /src\/deep\/b\.js\.ts:1:\d+ \w+\d+/);
    assert.match(refused(folder({ name: "acme", targets: ["js"] }, { "src/a.txt": "" })), /There is no source in/);
});

test("a file in the folder of a target stands for the original", () => {
    const files = { "src/js/main.ts": main('import { text } from "./text/words";'), "src/js/text/words.ts": 'import { one } from "./shared";\nimport { two } from "../two.js";\nexport function text(): int32 { return one() + two(); }',
        "src/text/shared.ts": one, "src/two.ts": one.replace("one", "two") };
    const settings = { ...program, files: "{target}/{path}" }, at = folder(settings, files);
    build(at);
    run(at, ["out/js/start.mjs"]);
    assert.match(refused(folder(settings, { ...files, "src/text/words.ts": one })), /one for all targets is not supported yet: .*src\/js\/text\/words\.ts/);
    assert.match(refused(folder(settings, { ...files, "src/js/text/words.ts": "export function text(): int32 { return true; }" })), /^src\/js\/text\/words\.ts:1:/);
});

test("a path that names the file of a target says what to write", () => {
    const hint = (settings, files) => refused(folder({ ...program, ...settings }, files)).split("\n")[0];
    const text = 'export function one(): int32 { return 1; }\n';
    assert.match(hint({}, { "src/main.ts": main('import { one } from "./p.js.ts";'), "src/p.js.ts": text }), /LINK01 .*Write \.\/p\.ts, which means/);
    assert.match(hint({ targets: ["js", "cil"] }, { "src/main.ts": main('import { one } from "./a/p.cil";'), "src/a/p.cil.ts": text }), /LINK01 .*Write \.\/a\/p\.ts, /);
    assert.match(hint({ files: "{target}/{path}" }, { "src/main.ts": main('import { up } from "./a/b";'), "src/a/b.ts": 'import { one } from "../js/p.ts";\nexport function up(): int32 { return one(); }', "src/js/p.ts": text }),
        /LINK01 .*Write \.\.\/p\.ts, /);
    assert.doesNotMatch(hint({}, { "src/main.ts": main('import { one } from "./p";') }), /Write/);
});
