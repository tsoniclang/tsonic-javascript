import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

// The rules are those of the frontend. The installed `@tsonic/host` is a link to its checkout.
const shared = name => import(new URL("../test/architecture/" + name, import.meta.resolve("@tsonic/host/build")));
const [{ checkStructure, inspect }, { unused }] = await Promise.all(["rules.ts", "unused.ts"].map(shared));

// What the rows of a `Program` refer to.
const program = ["@program/", "@core/", "@types/", "@names/standard", "@source/project", "@source/external", "@source/facts", "@syntax/operators"];
const general = ["@base/", "@platform/", "tsonic/", "platform/format.ts"];
const backend = {
    folders: ["tree", "runtime", "printer", "layout", "selection", "emit", "project"],
    outside(source, target) {
        const printing = /^(tree|runtime|printer)\//.test(source);
        return (printing ? general : general.concat(program)).some(start => target.startsWith(start));
    },
    levels: [],
    choices: new Map([
        ["BinaryOperator", "tree/operator.ts"], ["UnaryOperator", "tree/operator.ts"],
        ["Keyword", "tree/literal.ts"], ["RuntimeFile", "runtime/catalog.ts"], ["Form", "layout/shape.ts"], ["Counting", "layout/thread.ts"],
        ["Profile", "selection/options.ts"], ["LinkForm", "selection/library.ts"], ["LinkAccess", "selection/library.ts"], ["ConversionForm", "selection/conversion.ts"], ["TargetCode", "selection/diagnostic.ts"],
        ["TryForm", "emit/regions.ts"], ["StepWork", "emit/releases.ts"],
    ]),
};

test("a folder imports only from earlier ones, and nothing is declared without a use", async () => {
    const files = new Map();
    for (const path of await readdir("src", { recursive: true })) {
        if (path.endsWith(".ts")) files.set(path.replaceAll("\\", "/"), await readFile("src/" + path, "utf8"));
    }
    checkStructure(backend, files);
    assert.deepEqual(unused(files), []);
});

test("the rules refuse a later folder and a stage of the frontend that a program does not refer to", () => {
    const from = path => `import type { A } from "${path}";`;
    inspect(backend, "emit/a.ts", from("../selection/links.js") + from("@core/body"));
    for (const [file, path] of [["selection/a.ts", "../emit/body.js"], ["printer/a.ts", "../layout/layout.js"],
        ["tree/a.ts", "@core/body"], ["emit/a.ts", "@typing/check"], ["emit/a.ts", "@names/scopes"]]) {
        assert.throws(() => inspect(backend, file, from(path)), /imports/);
    }
});

test("no file has more than 600 lines", async () => {
    const found = [];
    for (const folder of ["src", "cli", "libraries", "scripts", "test"]) {
        for (const path of await readdir(folder, { recursive: true })) {
            if (!/\.(ts|js|mjs)$/.test(path) || path.includes("node_modules")) continue;
            if ((await readFile(folder + "/" + path, "utf8")).split("\n").length > 601) found.push(folder + "/" + path);
        }
    }
    assert.deepEqual(found, []);
});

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
