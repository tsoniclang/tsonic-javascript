import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

// The rules are those of the frontend. The installed `@tsonic/host` is a link to its checkout.
const shared = name => import(new URL("../test/architecture/" + name, import.meta.resolve("@tsonic/host/build")));
const [{ checkLength, checkStructure, inspect }, { unused }] = await Promise.all(["rules.ts", "unused.ts"].map(shared));

// What the rows of a `Program` refer to.
const program = ["@program/", "@core/", "@types/", "@names/standard", "@patterns/pattern", "@source/project", "@source/external", "@source/facts", "@syntax/operators"];
const general = ["@base/", "@platform/", "@patterns/characters", "tsonic/", "platform/format.ts"];
const backend = {
    folders: ["tree", "runtime", "printer", "layout", "selection", "emit", "project"],
    outside(source, target) {
        const printing = /^(tree|runtime|printer)\//.test(source);
        return (printing ? general : general.concat(program)).some(start => target.startsWith(start));
    },
    levels: [],
    choices: new Map([
        ["BinaryOperator", "tree/operator.ts"], ["UnaryOperator", "tree/operator.ts"],
        ["Keyword", "tree/literal.ts"], ["RuntimeFile", "runtime/catalog.ts"], ["Form", "layout/shape.ts"], ["Way", "layout/thread.ts"],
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

test("no written file has more than 600 lines", async () => {
    for (const folder of ["src", "command", "compiler", "examples", "libraries", "runtime", "scripts", "test"]) {
        for (const path of await readdir(folder, { recursive: true })) {
            if (!/\.(ts|js|mjs|mts)$/.test(path) || /(^|\/)(node_modules|out)\//.test(path)) continue;
            checkLength(folder + "/" + path, await readFile(folder + "/" + path, "utf8"));
        }
    }
    for (const ending of ["", "\n"]) {
        const lines = count => Array.from({ length: count }, () => "// one").join("\n") + ending;
        checkLength("a.ts", lines(600));
        assert.throws(() => checkLength("a.ts", lines(601)), /601 lines/);
    }
});

// The files of the list in section 1. A folder without files there is open: it can contain any.
function listing(design) {
    const written = [], planned = [], folders = [], path = [];
    for (const line of design.slice(design.indexOf("    src/\n")).split("\n\n")[0].split("\n")) {
        const [, space, name] = line.match(/^( +)(\S+)/);
        path.length = (space.length - 4) / 2;
        const full = path.join("") + name;
        if (name.endsWith("/")) { path.push(name); folders.push(full); }
        else (line.endsWith("(not written yet)") ? planned : written).push(full);
    }
    return { written, planned, open: folders.filter(folder => !written.concat(planned).some(file => file.startsWith(folder))) };
}

async function filesOf(folder) {
    const rows = await readdir(folder, { recursive: true, withFileTypes: true });
    return rows.filter(row => row.isFile()).map(row => (row.parentPath + "/" + row.name).replaceAll("\\", "/"));
}

test("the files are the ones in the design", async () => {
    const { written, planned, open } = listing(await readFile("docs/design/lld/01-output.md", "utf8"));
    const files = (await Promise.all(["src", "command", "compiler", "examples", "libraries", "runtime", "scripts", "test"].map(filesOf))).flat();
    assert.deepEqual(files.filter(file => !written.includes(file) && !open.some(folder => file.startsWith(folder))), [], "not in the design, or still marked as not written");
    assert.deepEqual(written.filter(file => !files.includes(file)), [], "in the design, but there is no such file");
    assert.equal(new Set([...written, ...planned]).size, written.length + planned.length);
    assert.deepEqual(open, ["examples/", "test/"]);
});

test("the design of the tests names their files, and no page names a test that is gone", async () => {
    const own = await readFile("docs/design/lld/08-tests.md", "utf8");
    const text = (await Promise.all((await filesOf("docs/design")).map(page => readFile(page, "utf8")))).join("\n");
    const names = page => new Set(page.match(/[a-z0-9-]+(?:\.[a-z0-9]+)*\.(?:mjs|ts|json|c)\b/g)), named = names(own), files = [];
    for (const folder of ["test", "test/support", "test/support/forms"]) {
        for (const entry of await readdir(folder, { withFileTypes: true })) if (entry.isFile()) files.push(entry.name);
    }
    assert.deepEqual(files.filter(file => !named.has(file)), [], "not in the design");
    const planned = [...own.matchAll(/([a-z0-9-]+\.test\.mjs) \(not written yet\)/g)].map(match => match[1]);
    assert.deepEqual(planned.filter(file => files.includes(file)), [], "still marked as not written");
    assert.deepEqual([...names(text)].filter(file => file.endsWith(".test.mjs") && !files.includes(file) && !planned.includes(file)), [], "in a design, but there is no such file");
});
