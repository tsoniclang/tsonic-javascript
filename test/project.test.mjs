import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { load, Project, store, texts } from "./project/build.mjs";

before(load);

// A library with one module.
function library() {
    const project = new Project();
    return { project, main: project.module("main.ts") };
}
const provider = 'export const calls = [];\nexport function run() { calls.push("run"); }\nexport function other() { calls.push("other"); }\n';

// R458
test("an application emits its main and selects nothing", () => {
    const start = extra => {
        const { project, main } = library(), run = project.function(main, "main");
        project.main(run);
        project.entry(main, "main", run);
        extra?.(project, main);
        return project;
    };
    const { launcher, exports, files } = start().done();
    assert.equal(launcher, "start.mjs");
    assert.deepEqual(exports, [{ module: "module0.mjs", name: "main", parameters: [], result: "Direct" }]);
    assert.deepEqual(files.map(file => file.path), ["module0.mjs", "start.mjs"]);
    const refused = "JS_ROOT Application emission uses the selected main entry";
    assert.equal(start((project, main) => project.choose(main, "main")).refused(), refused);
    assert.equal(start(project => project.chooseEntry(0)).refused(), refused);
});

test("a library needs a selection that its roots export", () => {
    const start = choose => {
        const { project, main } = library(), other = project.module("other.ts");
        project.entry(main, "run", project.function(main, "run"));
        project.function(other, "inner");
        choose?.(project, main, other);
        return project.refused();
    };
    assert.equal(start(), "JS_ROOT Select concrete exported library entries");
    assert.equal(start((project, main) => project.choose(main, "absent")), "JS_ROOT Missing concrete function export absent in main.ts");
    assert.equal(start((project, main) => project.choose(main, "run", "absent")), "JS_ROOT Missing concrete function export absent in main.ts");
    assert.equal(start((project, main, other) => project.choose(other, "inner")), "JS_ROOT Missing concrete function export inner in other.ts");
    assert.equal(start(project => project.choose(2, "run")), "JS_ROOT Selected module is not a library root");
    assert.equal(start(project => project.chooseEntry(1)), "JS_ROOT Entry belongs to another checked program");
});

// R459
test("an exported name must select one function", () => {
    const start = () => {
        const { project, main } = library();
        const [first, second] = [1, 2].map(() => project.entry(main, "size", project.function(main, "size")));
        return { project, main, first, second };
    };
    const several = start();
    several.project.choose(several.main, "size");
    assert.equal(several.project.refused(), "JS_NAME Several concrete entries for export size");
    const one = start();
    one.project.chooseEntry(one.second);
    assert.deepEqual(one.project.done().exports.map(row => row.name), ["size"]);
    const both = start();
    both.project.chooseEntry(both.first);
    both.project.chooseEntry(both.second);
    assert.equal(both.project.refused(), "JS_NAME Several selected entries export size at main.ts@200");
});

test("the same function under one name is one entry, but can be exported only once", () => {
    const { project, main } = library(), run = project.function(main, "run");
    project.entry(main, "run", run);
    project.publish(main, "run", run);
    assert.equal(project.done().exports.length, 1);
    const twice = library(), again = twice.project.function(twice.main, "run");
    twice.project.publish(twice.main, "run", again);
    twice.project.choose(twice.main, "run");
    assert.equal(twice.project.refused(), "JS_NAME Several selected entries export run at main.ts@100");
});

test("nothing is exported to the caller as then", () => {
    const refused = "JS_NAME Export then under a different name for safe dynamic import at ";
    const own = library();
    own.project.publish(own.main, "then", own.project.function(own.main, "then"));
    assert.equal(own.project.refused(), refused + "main.ts@100");
    const other = library(), leaf = other.project.module("leaf.ts");
    other.project.publish(other.main, "then", other.project.function(leaf, "other"));
    assert.equal(other.project.refused(), refused + "leaf.ts@100");
    const main = library(), run = main.project.function(main.main, "then");
    main.project.main(run);
    assert.equal(main.project.refused(), refused + "main.ts@100");
});

test("two roots can export the same name", () => {
    const { project, main } = library(), other = project.module("other.ts");
    project.publish(main, "run", project.function(main, "run"));
    project.publish(other, "run", project.function(other, "run"));
    assert.deepEqual(project.done().exports.map(({ module, name }) => module + " " + name), ["module0.mjs run", "module1.mjs run"]);
});

test("the manifest keeps the order of the selection", () => {
    const { project, main } = library();
    for (const name of ["a", "b", "c"]) project.entry(main, name, project.function(main, name));
    project.chooseEntry(2);
    project.choose(main, "a", "b");
    assert.deepEqual(project.done().exports.map(row => row.name), ["c", "a", "b"]);
});

test("only what the selection needs is emitted", () => {
    const { project, main } = library(), unused = project.module("unused.ts"), leaf = project.module("leaf.ts");
    const native = project.module("native.ts"), external = project.external(native, "print");
    const inner = project.function(leaf, "inner");
    project.publish(main, "run", project.function(main, "run", code => code.call(inner)));
    project.entry(main, "show", project.function(main, "show", code => code.external(external)));
    project.function(unused, "nobody");
    const files = texts(project.done());
    assert.deepEqual(Object.keys(files), ["module0.mjs", "module1.mjs"]);
    assert.doesNotMatch(files["module0.mjs"], /show/);
    assert.match(files["module1.mjs"], /function inner/);
});

// Each way in which a body can need the function `needed` of another module.
const ways = {
    "a call": (project, code, needed) => code.call(needed),
    "a function value": (project, code, needed) => code.call(project.function(0, "take"), project.functionValue(needed)),
    "a function inside a constant": (project, code, needed) =>
        code.call(project.function(0, "take"), project.aggregate(project.aggregate(project.functionValue(needed)))),
    "a module constant": (project, code, needed) => code.read(project.constant(0, "table", project.arrow, project.functionValue(needed)), project.arrow),
    "a closure": (project, code, needed) => code.close(project.closure(0, project.number, inner => inner.call(needed)), code.local(project.number), project.number),
    "a release": (project, code, needed) => {
        const type = project.owner("File");
        project.hook(type, needed);
        code.release(code.local(type), type);
    },
    "a captured owner": (project, code, needed) => {
        const type = project.owner("File");
        project.hook(type, needed);
        code.close(project.closure(0, type), code.local(type), type);
    },
    "an interface member": (project, code, needed) => {
        const type = project.owner("File"), seen = project.face();
        code.show(project.shown(type, seen, needed), code.local(type), seen);
    },
    "the release of an interface value": (project, code, needed) => {
        const type = project.owner("File"), seen = project.face();
        project.hook(type, needed);
        code.show(project.shown(type, seen, project.function(0, "draw")), code.local(type), seen);
    },
};
for (const [name, use] of Object.entries(ways)) test("a body needs a function through " + name, () => {
    const { project, main } = library(), leaf = project.module("leaf.ts"), needed = project.function(leaf, "needed");
    project.publish(main, "run", project.function(main, "run", code => use(project, code, needed)));
    assert.match(texts(project.done())["module1.mjs"], /function needed\(\) \{\s*\}\s*export \{ needed \};/);
});

test("a task releases its result, and a plain release needs nothing", () => {
    const start = write => {
        const { project, main } = library(), leaf = project.module("leaf.ts"), type = project.owner("File");
        project.hook(type, project.function(leaf, "close"));
        write(project, main, type);
        return project.done().files.length;
    };
    const publish = (project, main, write, task) => project.publish(main, "run", project.function(main, "run", write, task));
    assert.equal(start((project, main, type) => publish(project, main, code => code.output(type), true)), 2);
    assert.equal(start((project, main, type) => publish(project, main, code => code.output(type), false)), 1);
    assert.equal(start((project, main, type) => publish(project, main, code => code.release(code.local(type), type, true))), 1);
});

test("functions that call each other in a circle are found once", async () => {
    const { project, main } = library(), leaf = project.module("leaf.ts");
    // The third function is written after the two that call it.
    const second = project.function(leaf, "second", code => code.call(1));
    const first = project.function(main, "first", code => code.call(second));
    project.publish(main, "first", first);
    const output = project.done(), at = await store(output);
    assert.equal(output.files.length, 2);
    assert.equal(typeof (await import(at("module0.mjs"))).first, "function");
});

test("link names keep the names for the caller and get a number if they are taken", async () => {
    const { project, main } = library(), leaf = project.module("leaf.ts");
    const run = project.external(project.module("native.ts"), "run");
    const sizes = [1, 2, 3].map(() => project.function(leaf, "size", code => code.external(run)));
    const then = project.function(leaf, "then", code => code.external(run));
    const constant = project.constant(leaf, "size", project.arrow, project.functionValue(then));
    // The caller gets the last one as `size`, and one with the name that a number would give.
    project.publish(leaf, "size", sizes[2]);
    project.publish(leaf, "size_1", project.function(leaf, "other"));
    project.publish(main, "all", project.function(main, "all", code => {
        for (const needed of [...sizes, then]) code.call(needed);
        code.read(constant, project.arrow);
    }));
    project.bind(run);
    const output = project.done(), files = texts(output), exported = files["module1.mjs"].match(/(?<= as |\{ )[\w$]+(?= \};)/g);
    assert.deepEqual(exported, ["size", "size_1", "size_2", "size_3", "then_1", "size_4"]);
    assert.match(files["module0.mjs"], /import \{ size \} from "\.\/module1\.mjs"/);
    const at = await store(output, { "provider.mjs": provider });
    (await import(at("module0.mjs"))).all();
    assert.equal((await import(at("../provider.mjs"))).calls.length, 4);
    assert.equal((await import(at("module1.mjs"))).then, undefined);
});

test("a root exports a function of another module again", async () => {
    const { project, main } = library(), leaf = project.module("leaf.ts");
    const inner = project.function(leaf, "inner");
    project.publish(main, "outer", inner);
    project.publish(main, "twice", inner);
    project.publish(leaf, "shown", inner);
    const output = project.done(), files = texts(output), at = await store(output);
    assert.equal(files["module0.mjs"], 'export { shown as outer } from "./module1.mjs";\nexport { shown as twice } from "./module1.mjs";\n');
    const [outer, own] = [await import(at("module0.mjs")), await import(at("module1.mjs"))];
    assert.deepEqual([Object.keys(outer), Object.keys(own)], [["outer", "twice"], ["shown"]]);
    assert.equal(outer.outer, own.shown);
});

test("an external function is imported from its provider and its module has no file", async () => {
    const { project, main } = library(), native = project.module("native.ts");
    const [first, second, unused] = ["print", "open", "none"].map((name, i) => project.external(native, name, { start: 10 * i, change: i === 1 }));
    project.publish(main, "run", project.function(main, "run", code => {
        code.external(second);
        code.external(first);
        code.external(second);
    }));
    project.bind(unused, { revision: "old" });
    project.bind(unused, { inert: false });
    project.bind(9);
    project.bind(first);
    project.bind(second, { symbol: "other", locations: true });
    const output = project.done(), at = await store(output, { "provider.mjs": provider });
    assert.deepEqual(output.files.map(file => file.path), ["module0.mjs"]);
    const evidence = { artifact: "a", dependencyClosure: "c", importOnlyRun: "r", inert: true, profile: "Node" };
    const row = (start, symbol, convention) => ({ source: "native.ts", start, revision: "1", specifier: "../provider.mjs", symbol, convention, evidence });
    assert.equal(JSON.stringify(output.bindings), JSON.stringify([row(10, "other", "Locations"), row(0, "run", "Values")]));
    (await import(at("module0.mjs"))).run();
    assert.deepEqual((await import(at("../provider.mjs"))).calls, ["other", "run", "other"]);
});

for (const [name, options, message] of [
    ["is missing", null, "Expected a binding for print at 1"],
    ["has another revision", { revision: "2" }, "Expected a binding for print at 1"],
    ["passes values", { locations: false }, "Mutable operation requires a Locations binding for print"],
    ["is for a worker", { worker: true }, "Missing Node loading evidence for print"],
    ["is not inert", { inert: false }, "Incomplete Node loading evidence for print"],
    ...["artifact", "closure", "run", "symbol", "specifier"].flatMap(field => ["", " \t\u2028"].map(text =>
        ["has the " + field + " " + JSON.stringify(text), { [field]: text }, "Incomplete Node loading evidence for print"])),
]) test("a binding is refused if it " + name, () => {
    const { project, main } = library(), print = project.external(project.module("native.ts"), "print", { change: true });
    project.publish(main, "run", project.function(main, "run", code => code.external(print)));
    if (options) project.bind(print, { locations: true, ...options });
    assert.equal(project.refused(), "JS_PROVIDER " + message + " at main.ts@101");
});

test("two bindings are refused, and a worker needs evidence for a worker", () => {
    const start = () => {
        const { project, main } = library(), print = project.external(project.module("native.ts"), "print");
        // The use is a constant, and its place is the operation that reads it.
        const take = project.function(main, "take");
        project.publish(main, "run", project.function(main, "run", code => code.call(take, project.externalValue(print))));
        return { project, print };
    };
    const twice = start();
    twice.project.bind(twice.print);
    twice.project.bind(twice.print, { revision: "2" });
    assert.equal(twice.project.refused(), "JS_PROVIDER Duplicate binding for print at main.ts@201");
    const thread = start();
    thread.project.bind(thread.print);
    assert.equal(thread.project.refused(true), "JS_PROVIDER Missing NodeWorker loading evidence for print at main.ts@201");
    const worker = start();
    worker.project.bind(worker.print, { worker: true });
    assert.equal(worker.project.done(true).profile, "NodeWorker");
});

const largest = 2 ** 29 - 1;
for (const [name, type, message] of [
    ["a text", project => project.words, "JS_PROVIDER Worker mutex has no transferable layout for String"],
    ["a function", project => project.arrow, "JS_PROVIDER Worker mutex has no transferable layout for Callable"],
    ["an interface", project => project.holder(project.face()), "JS_PROVIDER Worker mutex has no transferable layout for Interface"],
    ["a resource", project => project.shared(project.number), "JS_PROVIDER Worker mutex has no transferable layout for Shared"],
    ["a loan", project => project.holder(project.number, true), "JS_PROVIDER Worker mutex cannot transfer a loan or an unresolved field"],
    ["a class that contains itself", project => project.endless(), "JS_PROVIDER Worker mutex needs finite inline storage"],
    ["too many numbers", project => project.numbers(largest + 1), "JS_LIMIT Worker mutex payload exceeds the supported buffer size"],
    ["too many bytes together", project => project.holder(project.holder(project.numbers(largest + 1))), "JS_LIMIT Worker mutex payload exceeds the supported buffer size"],
    ["the largest array", project => project.numbers(largest), null],
    ["a number", project => project.holder(project.number), null],
]) test("a mutex with " + name + (message === null ? " is emitted" : " is refused") + " for a worker", () => {
    const start = () => {
        const { project, main } = library(), plain = project.mutex(project.number), mutex = project.mutex(type(project));
        // Nothing reaches the first function, so its place does not count.
        project.function(main, "unused", code => code.lock(mutex));
        project.publish(main, "run", project.function(main, "run", code => { code.lock(plain, true); code.lock(mutex); code.lock(mutex); }));
        return project;
    };
    if (message === null) assert.equal(start().done(true).profile, "NodeWorker");
    else assert.equal(start().refused(true), message + " at main.ts@202");
    assert.equal(start().refused(false), "JS_PROVIDER Synchronous mutex operations require the Node worker profile at main.ts@201");
});

test("the manifest says which parameters are addresses", () => {
    const { project, main } = library(), { number } = project, pixel = project.owner("Pixel");
    project.publish(main, "raise", project.function(main, "raise", code => {
        code.input(number);
        const target = code.input(number, true);
        code.input(pixel, true);
        code.replace(target, number);
    }));
    assert.deepEqual(project.done().exports[0].parameters, ["Direct", "Location", "Direct"]);
});

test("a value is direct if an external function has the same type", () => {
    const { project, main } = library(), print = project.external(project.module("native.ts"), "print");
    const count = project.function(main, "count", code => code.output(project.number)), take = project.function(main, "take");
    project.publish(main, "count", count);
    project.publish(main, "run", project.function(main, "run", code => code.call(take, project.functionValue(count), project.externalValue(print))));
    project.bind(print);
    assert.equal(project.done().exports[0].result, "Direct");
});

test("a diagnostic of emit ends the emission", () => {
    const { project, main } = library();
    project.publish(main, "deep", project.function(main, "deep"));
    assert.equal(project.refused(), "JS_LIMIT Too deep");
});

for (const worker of [false, true]) test("an application runs" + (worker ? " in a worker" : "") + " with the runtime files it uses", async () => {
    const { project, main } = library(), print = project.external(project.module("native.ts"), "print");
    const lock = project.function(main, "lock", code => code.external(print));
    project.main(project.function(main, "main", code => code.call(lock)));
    project.bind(print, { worker });
    const output = project.done(worker);
    assert.deepEqual(output.runtime, ["mutex.mjs", "fault.mjs", ...worker ? ["worker.mjs"] : []]);
    assert.deepEqual(output.files.map(file => file.path), ["module0.mjs", "start.mjs", ...worker ? ["worker.mjs"] : []]);
    const at = await store(output, { "provider.mjs":
        'import { isMainThread } from "node:worker_threads";\nexport function run() { console.log(isMainThread ? "main" : "worker"); }\n' });
    assert.equal(execFileSync(process.execPath, [fileURLToPath(at("start.mjs"))], { encoding: "utf8", timeout: 15000 }), worker ? "worker\n" : "main\n");
});

test("the output is the same for the same program", () => {
    const make = () => {
        const { project, main } = library(), leaf = project.module("leaf.ts"), inner = project.function(leaf, "inner");
        project.publish(main, "run", project.function(main, "run", code => code.call(inner)));
        return JSON.stringify(project.done());
    };
    assert.equal(make(), make());
});
