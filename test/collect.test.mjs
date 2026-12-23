import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { collect } from "../cli/collect.js";
import { explanation } from "../cli/messages.js";
import { question } from "../cli/npm.js";
import { checkReport } from "../cli/report.js";
import { application, moduleOf, Sources } from "../cli/sources.js";
import { describe } from "../libraries/describe.mjs";
import { run } from "./support/project.mjs";

mkdirSync(".temp", { recursive: true });

// A folder with these files. An object is written as JSON.
function folder(files) {
    const made = mkdtempSync(resolve(".temp/collect-"));
    for (const [path, content] of Object.entries({ "package.json": {}, ...files })) {
        mkdirSync(dirname(join(made, path)), { recursive: true });
        writeFileSync(join(made, path), typeof content === "string" ? content : JSON.stringify(content));
    }
    return made;
}

// The compiler, with a note for each answer. `rounds` has the open questions of each round.
function noted(rounds, answers) {
    const note = (name, write) => (project, ...inputs) => { answers.push(write(...inputs)); return api[name](project, ...inputs); };
    return {
        ...api,
        wantedModules(project) {
            const wanted = api.wantedModules(project);
            if (wanted.state === "open") rounds.push(wanted.rows.map(row => (row.path ?? row.specifier) + ": " + row.names.join(" ")));
            return wanted;
        },
        addModule: note("addModule", (instance, module) => "add " + instance + " " + module),
        restrictModule: note("restrictModule", (instance, module) => "restrict " + module),
        mapModule: note("mapModule", (owner, specifier, instance, module) => "map " + specifier + " " + instance + " " + module),
        answerMissing: note("answerMissing", (instance, path) => "missing " + path),
        answerUnknown: note("answerUnknown", (instance, specifier, reason) => "unknown " + specifier + ": " + reason),
    };
}

// Collects and checks a project of a folder. `modules` are the paths of an accepted program.
async function gather(at, { root = "main.ts", limit = 1 << 20 } = {}) {
    const rounds = [], answers = [], owner = application(at), sources = new Sources(owner, limit);
    const { project } = await collect(noted(rounds, answers), { application: true, diagnostics: 20,
        roots: [sources.root(moduleOf(owner, join(at, root)))] }, sources);
    const check = api.checkSource(project);
    const modules = check.program === null ? null : api.programModules(check.program).map(row => row.instance + " " + row.module);
    return { rounds, answers: answers.slice(1), modules, lines: check.program === null ? checkReport(check, row => sources.hint(row)) : [], native: (instance, module) => sources.native(instance, module) };
}

const main = (...imports) => imports.join("\n") + "\nexport function main(): void {}\n";
const one = "export function one(): int32 { return 1; }\n";
// A Tsonic library in node_modules, and the package.json of a project that uses some.
const library = (name, settings, files, more = {}) => Object.fromEntries([
    ["package.json", { name, version: "1.0.0", ...more }], ["tsonic.json", { targets: ["js"], ...settings }], ...Object.entries(files),
].map(([path, content]) => ["node_modules/" + name + "/" + path, content]));
const uses = (...names) => ({ "package.json": { dependencies: Object.fromEntries(names.map(name => [name, "1.0.0"])) } });
const refusal = async files => {
    const { lines, answers } = await gather(folder(files));
    return [lines.map(line => line.split(" ").slice(1, 3).join(" ")), answers];
};
const fails = (files, message, options) => assert.rejects(async () => gather(folder(files), options), message);

test("the rounds of the example in the design", async () => {
    const at = folder({
        ...uses("acme"), ...library("acme", { name: "acme" }, { "src/words.ts": one }),
        "main.ts": main('import { text } from "./text";', 'import { readFileSync } from "node:fs";'),
        "text.ts": 'import { one } from "acme/words"; import { existsSync } from "node:fs"; export function text(): int32 { return one(); }',
        "other.ts": "this is no source of the program",
    });
    const { rounds, answers } = await gather(at);
    assert.deepEqual(rounds, [["text.ts: text", "node:fs: readFileSync"], ["node:fs: existsSync readFileSync", "acme/words: one"],
        ["node:fs: existsSync readFileSync"]]);
    assert.deepEqual(answers.slice(0, 3), ["add project text.ts", "add acme@1.0.0:node_modules/acme words.ts", "map acme/words acme@1.0.0:node_modules/acme words.ts"]);
    assert.equal(answers.length, 4);
    assert.match(answers[3], /^unknown node:fs: /);
});

test("./a/b, ./a/b.ts and ./a/b.js are one file, from every folder", async () => {
    const { rounds, answers, modules } = await gather(folder({
        "main.ts": main('import { one } from "./a/b";', 'import { one as two } from "./a/b.ts";', 'import { one as three } from "./a/b.js";', 'import { up } from "./a/c";'),
        "a/b.ts": one, "a/c.ts": 'import { one } from "../a/b"; export function up(): int32 { return one(); }',
    }));
    assert.deepEqual(rounds, [["a/b.ts: one", "a/c.ts: up"]]);
    assert.deepEqual(answers, ["add project a/b.ts", "add project a/c.ts"]);
    assert.deepEqual(modules, ["project a/b.ts", "project a/c.ts", "project main.ts"]);
});

test("a path without a file is missing", async () => {
    assert.deepEqual(await refusal({ "main.ts": main('import { a } from "./none";', 'import { b } from "./folder";', 'import { c } from "./own.js.ts";'),
        "folder/index.ts": one, "own.js.ts": one }), [
        ['LINK01 "./none"', 'LINK01 "./folder"', 'LINK01 "./own.js.ts"'], ["missing none.ts", "missing folder.ts", "missing own.js.ts"]]);
    await fails({}, /There is no source main\.ts/);
    await fails({ "main.js.ts": main() }, /There is no source main\.js\.ts/, { root: "main.js.ts" });
    await fails({ "main.mts": main() }, /There is no source main\.mts/, { root: "main.mts" });
    await fails({}, /Source outside project/, { root: "../main.ts" });
});

test("the file of a target is a module for this target only", async () => {
    const files = { "main.ts": main('import { a } from "./a";'), "a.js.ts": 'import { one } from "./b"; export function a(): int32 { return one(); }', "b.ts": one };
    assert.deepEqual(await refusal(files), [['LINK09 "./a"'], ["add project a.ts", "restrict a.ts", "add project b.ts"]]);
    const { "main.ts": text, ...others } = files;
    const { modules, lines } = await gather(folder({ ...others, "main.js.ts": text }));
    assert.deepEqual([modules, lines], [["project a.ts", "project b.ts", "project main.ts"], []]);
});

test("the file of a target has to offer what the file for all targets says", async () => {
    const files = { "main.ts": main('import { a } from "./a";'), "a.js.ts": 'import { one } from "./b"; export function a(): int32 { return one(); }', "b.ts": one };
    const { modules, answers } = await gather(folder({ ...files, "a.ts": 'import { none } from "./none"; export function a(): int32 { return none(); }' }));
    assert.deepEqual([modules, answers], [["project a.ts", "project b.ts", "project main.ts"], ["add project a.ts", "add project b.ts"]]);
    const { lines } = await gather(folder({ ...files, "a.ts": "export function a(): string { return none(); }" }));
    assert.equal(lines.length, 2);
    assert.match(lines[0], /a\.js\.ts:1:\d+ LINK08 /);
    assert.match(lines[1], /related .*a\.ts:1:\d+$/);
});

test("the names of an ambient module need no import", async () => {
    const used = settings => ({ ...uses("acme"), "tsonic.json": { targets: ["js"], source: ".", ...settings },
        ...library("acme", { name: "acme" }, { "src/index.ts": one }), "main.ts": "export function main(): void { one(); }" });
    const { modules } = await gather(folder(used({ ambient: ["acme"] })));
    assert.deepEqual(modules, ["acme@1.0.0:node_modules/acme index.ts", "project main.ts"]);
    assert.match((await gather(folder(used({})))).lines[0], /main\.ts:1:\d+ BIND04/);
    assert.match((await gather(folder(used({ ambient: ["acme", "none"] })))).lines[0], /tsonic\.json LINK07 /);
});

test("the settings of the package say where its sources are", async () => {
    const files = { "code/main.ts": main('import { one } from "./a";'), "code/a.ts": one };
    const { modules } = await gather(folder({ "tsonic.json": { targets: { js: {}, cil: {} }, source: "code", main: "code/main.ts" }, ...files }), { root: "code/main.ts" });
    assert.deepEqual(modules, ["project a.ts", "project main.ts"]);
    const wrong = (settings, message) => fails({ "tsonic.json": settings, "src/main.ts": main() }, message, { root: "src/main.ts" });
    await wrong({ targets: ["cil"] }, /not made for js/);
    await wrong({ targets: ["js"], sources: "src" }, /Unknown field sources in .*tsonic\.json/);
    for (const [field, values] of Object.entries({ targets: [undefined, [], ["js", "js"], [1], "js"], source: [1, "../a", "/a"], name: ["", "./a", "tsonic", "tsonic:a"],
        main: [1, "../main.ts", "main"], ambient: [{}], files: ["{path}", "{target}", "{path}.{path}", "../{target}/{path}", "{path}.{other}"], output: ["", "../out", "/out", "src", "."] })) {
        for (const value of values) await wrong({ targets: ["js"], [field]: value }, new RegExp("Wrong field " + field));
    }
    await wrong("{", SyntaxError);
    await wrong([], /Expected an object/);
});

test("a name of an installed Tsonic library is a module of it", async () => {
    const at = folder({
        "package.json": { devDependencies: { "npm-name": "1" }, peerDependencies: { "node-js": "1" }, optionalDependencies: { gone: "1" } },
        ...library("npm-name", { name: "acme" }, { "src/index.ts": 'export { one } from "./deep/one";', "src/deep/one.ts": one }),
        ...library("node-js", { name: "node:", source: "." }, { "fs/promises.ts": one }),
        "main.ts": main('import { one } from "acme";', 'import { one as two } from "acme/deep/one";', 'import { one as three } from "node:fs/promises";'),
    });
    const { modules, answers } = await gather(at);
    assert.deepEqual(modules, ["node-js@1.0.0:node_modules/node-js fs/promises.ts", "npm-name@1.0.0:node_modules/npm-name deep/one.ts",
        "npm-name@1.0.0:node_modules/npm-name index.ts", "project main.ts"]);
    assert.equal(answers.filter(text => text.startsWith("add ")).length, 3, "a module that is asked for by path and by name is added once");
});

test("a library that has a name keeps it, and says why it has no module", async () => {
    const files = {
        ...uses("acme", "net"), ...library("acme", { name: "acme" }, { "src/index.ts": one }), ...library("net", { name: "net:", targets: ["cil"] }, { "src/a.ts": one }),
    };
    const reasonOf = async specifier => {
        const { lines, answers } = await gather(folder({ ...files, "main.ts": main(`import { one } from "${specifier}";`) }));
        assert.match(lines[0], /LINK07/);
        const reason = answers[0].replace("unknown " + specifier + ": ", "");
        assert.ok(lines[0].endsWith(explanation("LINK07") + " " + reason));
        return reason;
    };
    assert.equal(await reasonOf("acme/none"), "The library acme@1.0.0:node_modules/acme has no module none.");
    assert.equal(await reasonOf("net:a"), "The library net@1.0.0:node_modules/net is not made for js.");
    for (const specifier of ["acme/", "acme//index", "acme/../index", "acme/./index"]) assert.match(await reasonOf(specifier), /no module with such a name/);
    assert.match(await reasonOf("tsonic/other"), /Names that begin with tsonic/);
    assert.equal(await reasonOf("acmes"), "There is no package acmes in node_modules.");
    await fails({ ...uses("acme"), ...library("acme", {}, {}), "main.ts": main('import { a } from "acme";') }, /A library needs a name/);
    await fails({ ...uses("acme"), ...library("acme", { name: "acme", targets: ["js", "cil"] }, { "src/index.js.ts": one }), "main.ts": main('import { one } from "acme";') },
        /A library for several targets has a file for one target/);
});

test("two libraries with one name are two owners", async () => {
    const both = files => ({ ...uses("a", "b"), ...library("a", { name: "acme" }, { "src/db.ts": one }), ...library("b", { name: "acme/db" }, files),
        "main.ts": main('import { one } from "acme/db";') });
    assert.deepEqual((await refusal(both({ "src/index.ts": one })))[0], ['LINK02 "acme/db"']);
    const [codes, [answer]] = await refusal(both({}));
    assert.deepEqual([codes, answer], [['LINK07 "acme/db"'],
        "unknown acme/db: Several installed libraries have this name: a@1.0.0:node_modules/a, b@1.0.0:node_modules/b."]);
});

test("each package has its own libraries, also two versions of one", async () => {
    const inner = Object.fromEntries(Object.entries(library("words", { name: "words" }, { "src/index.ts": one }, { version: "2.0.0" }))
        .map(([path, content]) => ["node_modules/user/" + path, content]));
    const files = {
        ...uses("user", "words"), ...library("words", { name: "words" }, { "src/index.ts": one }), ...inner,
        ...library("user", { name: "user" }, { "src/index.ts": 'export { one } from "words";' }, { dependencies: { words: "2" }, devDependencies: { hidden: "1" } }),
        ...library("hidden", { name: "hidden" }, { "src/index.ts": one }),
        "main.ts": main('import { one } from "user";', 'import { one as two } from "words";'),
    };
    assert.deepEqual((await gather(folder(files))).modules, ["project main.ts", "user@1.0.0:node_modules/user index.ts",
        "words@1.0.0:node_modules/words index.ts", "words@2.0.0:node_modules/user/node_modules/words index.ts"]);
    const { answers } = await gather(folder({ ...files, "node_modules/user/src/index.ts": 'export { one } from "hidden";' }));
    assert.ok(answers.some(text => text.startsWith("unknown hidden: ")), "the libraries for the work on a library are not those of its users");
});

test("the question for npm has what the reader needs", async () => {
    const types = resolve("node_modules/@tsonic/host/node_modules/@types");
    const at = folder({ "main.ts": main('import * as fs from "node:fs";', 'import { join } from "node:path";')
        .replace("{}", "{ fs.statSync(join(fs.name, fs.name)).isFile(); }") });
    const asked = [], owner = application(at), sources = new Sources(owner, new Map(), 1 << 20);
    mkdirSync(join(at, "node_modules"));
    symlinkSync(types, join(at, "node_modules/@types"));
    await collect(api, { application: true, diagnostics: 20, roots: [sources.root("main.ts")] }, {
        source: () => null, library: () => null, ambient: () => [],
        async others(rows, members) {
            asked.push(await question(rows, members, () => at));
            return { modules: [], answers: rows.map(() => ({ reason: "none" })) };
        },
    });
    assert.equal(asked.length, 1, "the reader is asked once");
    const [{ uses, members, found }] = asked;
    assert.deepEqual(uses.map(({ library, names }) => [library.native, names]), [["node:fs", ["name", "statSync"]], ["node:path", ["join"]]]);
    assert.deepEqual(members, ["isFile", "name", "statSync"]);
    assert.ok(found.every(row => row.found));
    const rows = new Map(describe(at, uses, members).map(row => [row.native, row.items]));
    assert.ok(rows.get("node:fs").some(item => item.members?.some(member => member.text.startsWith("isFile("))), "a member that is used is described");
    assert.ok(rows.get("node:path").some(item => item.text.includes("function join(")));
});

test("the reader is not asked if the sources have a finding", async () => {
    const { rounds, answers, lines } = await gather(folder({ "main.ts": main('import { a } from "./a";', 'import { b } from "b";'), "a.ts": "export function a( {" }));
    assert.equal(rounds.length, 1);
    assert.deepEqual(answers, ["add project a.ts"]);
    assert.ok(lines.length > 0 && lines.every(line => !line.includes("LINK")));
});

test("the sources have a limit of bytes together", async () => {
    const text = main('import { one } from "./a";');
    const files = { "main.ts": text, "a.ts": one }, bytes = text.length + one.length;
    assert.deepEqual((await gather(folder(files), { limit: bytes })).lines, []);
    await fails(files, /The sources have more than \d+ bytes, with .*a\.ts/, { limit: bytes - 1 });
});

const declared = "export declare function read(): int32;\n";
const rules = { read: { fails: false, reenters: false, thread: "any", requires: "nothing" } };

test("rules belong to the module beside them, and so does the native file", async () => {
    const plain = folder({ "main.ts": main('import { read } from "./a/b";', 'import { one } from "./c";'), "a/b.ts": declared, "a/b.rules.json": rules, "c.ts": one });
    const { lines, native } = await gather(plain);
    assert.deepEqual([lines, native("project", "a/b.ts"), native("project", "c.ts")], [[], join(plain, "a/b.mjs"), null]);
    // A module that exists for this target only, and native files in a place of their own.
    const own = folder({ "tsonic.json": { targets: ["js", "cil"], native: "{target}/{path}" }, "src/main.ts": main('import { read } from "./a";'),
        "src/a.js.ts": declared, "src/a.js.rules.json": rules });
    const made = await gather(own, { root: "src/main.ts" });
    assert.match(made.lines.join("\n"), /LINK09/);
    assert.equal(made.native("project", "a.ts"), join(own, "src/js/a.mjs"));
    const without = await gather(folder({ "main.ts": main('import { read } from "./a";'), "a.ts": declared }));
    assert.match(without.lines.join("\n"), /^\S+\/a\.ts:1:1 EXTERNAL01 /);
});

test("a library has rules only if it is made for one target", async () => {
    const make = targets => ({ ...uses("acme"), ...library("acme", { name: "acme", targets }, { "src/index.ts": declared, "src/index.rules.json": rules }),
        "main.ts": main('import { read } from "acme";') });
    assert.deepEqual((await gather(folder(make(["js"])))).lines, []);
    await fails(make(["js", "cil"]), /A library for several targets has functions for one target: .*index\.rules\.json/);
});

test("the command takes one source and finds the others", () => {
    const driver = resolve("dist/driver.js"), at = folder({ "main.ts": main('import { one } from "./a/b";'), "a/b.ts": one });
    run(at, [driver, "--out", "out", "--app", "main.ts"]);
    assert.match(run(at, [driver, "--out", "again", "--app", "main.ts", "a/b.ts"], { status: 1 }).stderr, /^Usage: tsonic-js/);
    assert.match(run(at, [driver, "--contracts", "a.json", "--out", "again", "--app", "main.ts"], { status: 1 }).stderr, /^Usage: tsonic-js/);
});

test("every code of the frontend has an explanation", () => {
    const codes = readFileSync("node_modules/@tsonic/host/docs/handbook/errors.md", "utf8").matchAll(/^\| `([A-Z]+\d+)` \| (.*?) \|$/gm);
    const rows = [...codes].map(([, code]) => code);
    assert.ok(rows.length > 50);
    assert.deepEqual(rows.filter(code => explanation(code) === undefined), []);
});
