import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, test } from "node:test";
import { createOptions } from "@tsonic/javascript";
import { load, Project } from "../project/build.mjs";

before(load);

// A library whose function adds its input to itself, and calls an external function.
function program() {
    const project = new Project(), main = project.module("main.ts"), events = project.module("events.ts");
    project.external(events, "unused");
    const run = project.external(events, "run", { start: 40 });
    project.publish(main, "go", project.function(main, "go", code => {
        const it = code.input(project.number);
        code.external(run);
        code.double(it);
    }));
    return { project, run: "run" };
}

test("the declarations have the functions of the package, with the same inputs", async () => {
    const functions = text => [...text.matchAll(/^export function (\w+)\(([^)]*)\)/gm)]
        .map(([, name, inputs]) => [name, inputs.split(",").map(input => input.trim().split(":")[0])]);
    const [types, code] = await Promise.all(["compiler/target.d.ts", "src/index.ts"].map(path => readFile(path, "utf8")));
    assert.deepEqual(functions(types), functions(code));
    assert.ok(functions(code).length > 5);
});

test("the package exposes a writable test flag that defaults to false", async () => {
    const types = await readFile("compiler/target.d.ts", "utf8");
    assert.match(types, /export type JavaScriptOptions = Handle<"JavaScriptOptions"> & \{ test: boolean \};/);
    for (const worker of [false, true]) {
        const options = createOptions(worker);
        assert.equal(options.test, false);
        options.test = true;
        assert.equal(options.test, true);
        assert.equal(createOptions(worker).test, false);
    }
});

test("the results have the fields that the declarations name", async () => {
    const types = await readFile("compiler/target.d.ts", "utf8");
    const fields = name => [...types.match(new RegExp("interface " + name + " \\{([^}]*)\\}"))[1].matchAll(/readonly (\w+):/g)].map(([, field]) => field);
    const { project, run } = program();
    project.link(run);
    const output = project.done();
    assert.deepEqual(Object.keys(output), fields("JavaScriptProject"));
    assert.deepEqual(Object.keys(output.files[0]), fields("JavaScriptFile"));
    assert.deepEqual(Object.keys(output.exports[0]), fields("JavaScriptExport"));
    assert.deepEqual(Object.keys(output.bindings[0]), fields("JavaScriptBinding"));
    assert.deepEqual(Object.keys(program().project.externals()[0]), fields("ExternalSite"));
    const { diagnostic } = program().project.emit();
    assert.deepEqual([diagnostic.code, Object.keys(diagnostic.site)], ["JS_PROVIDER", ["instance", "source", "start"]]);
});
