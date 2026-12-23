import assert from "node:assert/strict";
import { cp, mkdir, symlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { before, test } from "node:test";
import { arm, element, field, load, Program, target } from "./program/build.mjs";

const folder = resolve(".temp/emit");
let number = 0;
before(async () => {
    await load();
    await mkdir(folder + "/runtime", { recursive: true });
    await cp("src/runtime", folder + "/runtime", { recursive: true, filter: path => !path.endsWith(".ts") });
    await writeFile(folder + "/package.json", '{ "type": "module" }');
});

// The functions and the text of the first output module.
async function run(program, provided = "") {
    const place = folder + "/case" + (number += 1), files = program.files();
    await mkdir(place, { recursive: true });
    // A run before this one made the same folders.
    await symlink(folder + "/runtime", place + "/runtime").catch(error => { if (error.code !== "EEXIST") throw error; });
    await writeFile(place + "/provided.mjs", provided);
    for (const { path, text } of files) await writeFile(place + "/" + path, text);
    return { text: files[0].text, texts: files.map(file => file.text), api: await import(place + "/" + files[0].path) };
}

// A program with a class of two numbers, and functions that make it and count.
function start() {
    const program = new Program(), { int32 } = program;
    const pixel = program.record("Pixel", { red: int32, blue: int32 });
    return { program, pixel, int32 };
}

// The value in the return of the function.
function finish(code, name, type, value, content) {
    const out = code.output(type, content);
    code.leave(out, value);
    return code.done(name, out, type, content);
}

// new Pixel(red, blue), in the slot `made`
function build(code, made, values) {
    code.begin(made);
    values.forEach((value, position) => code.write([made, field(position, code.types[value])], value));
    code.complete(made);
    return made;
}

// it = value, where `it` is a loan for change
function setter(program, type = program.int32) {
    const code = program.code(), it = code.input(type, "change"), from = code.input(type);
    code.write([it, target(type)], from);
    return code.done("set");
}

// Objects.

test("an object whose fields are written in order is one literal", async () => {
    const { program, pixel, int32 } = start();
    const line = program.record("Line", { from: pixel, length: int32, to: pixel });
    const next = program.external("next", "./provided.mjs", [], int32);
    const code = program.code(), read = () => code.callExternal(next, [], code.temporary(int32));
    const made = code.local(line);
    code.begin(made);
    const from = build(code, code.temporary(pixel), [read(), read()]);
    code.write([made, field(0, pixel)], code.move(code.temporary(pixel), [from]));
    code.write([made, field(1, int32)], read());
    const to = build(code, code.temporary(pixel), [read(), read()]);
    code.write([made, field(2, pixel)], code.move(code.temporary(pixel), [to]));
    code.complete(made);
    finish(code, "make", line, code.move(code.temporary(line), [made]));
    const { text, api } = await run(program, "let count = 0; export function next() { return count += 1; }");
    assert.deepEqual(api.make(), { from: { red: 1, blue: 2 }, length: 3, to: { red: 4, blue: 5 } });
    assert.deepEqual(Object.keys(api.make()), ["from", "length", "to"]);
    assert.doesNotMatch(text, /void 0/);
    assert.doesNotMatch(text, /\w\.(red|from|length|to) =/);
});

test("a statement between the fields of a literal keeps their order", async () => {
    const { program, pixel, int32 } = start();
    const next = program.external("next", "./provided.mjs", [], int32);
    const code = program.code(), made = code.local(pixel);
    code.begin(made);
    code.write([made, field(0, int32)], code.callExternal(next, [], code.temporary(int32)));
    code.callExternal(next, []);
    code.write([made, field(1, int32)], code.compute(code.temporary(int32), "Add", [code.callExternal(next, [], code.temporary(int32))], 1));
    code.complete(made);
    finish(code, "make", pixel, code.move(code.temporary(pixel), [made]));
    const { text, api } = await run(program, "let count = 0; export function next() { return count += 1; }");
    assert.deepEqual(api.make(), { red: 1, blue: 4 });
    assert.doesNotMatch(text, /void 0/);
});

const separate = {
    "a field is read before the end": (code, made, a, b, int32) => {
        code.begin(made);
        code.write([made, field(0, int32)], a);
        code.write([made, field(1, int32)], code.compute(code.temporary(int32), "Add", [made, field(0, int32)], [b]));
        code.complete(made);
    },
    "a field is written twice": (code, made, a, b, int32) => {
        code.begin(made);
        code.write([made, field(0, int32)], b);
        code.write([made, field(0, int32)], a);
        code.write([made, field(1, int32)], code.compute(code.temporary(int32), "Add", [a], [b]));
        code.complete(made);
    },
    "the fields have another order": (code, made, a, b, int32) => {
        code.begin(made);
        code.write([made, field(1, int32)], code.compute(code.temporary(int32), "Add", [a], [b]));
        code.write([made, field(0, int32)], a);
        code.complete(made);
    },
    "a branch writes a field": (code, made, a, b, int32) => {
        code.begin(made);
        code.write([made, field(0, int32)], a);
        const less = code.compare(code.temporary(code.program.truth), "less", [a], [b]);
        code.choose([less], () => code.write([made, field(1, int32)], code.compute(code.temporary(int32), "Add", [a], [b])),
            () => code.write([made, field(1, int32)], a));
        code.complete(made);
    },
};
for (const [name, write] of Object.entries(separate)) test(`an object is written field by field if ${name}`, async () => {
    const { program, pixel, int32 } = start();
    const code = program.code(), a = code.input(int32), b = code.input(int32), made = code.local(pixel);
    write(code, made, a, b, int32);
    finish(code, "make", pixel, code.move(code.temporary(pixel), [made]));
    const { text, api } = await run(program);
    assert.deepEqual(api.make(2, 3), { red: 2, blue: 5 });
    assert.deepEqual(Object.keys(api.make(2, 3)), ["red", "blue"]);
    assert.match(text, /\{ red: void 0, blue: void 0 \}/);
});

// The call for the second field fails, and something is released.
const failures = [["needs a field of it", made => [made, 0], false, 0], ["needs something else", (made, other) => [other], false, 4],
    ["needs something else, in a `try` that ends before the object", (made, other) => [other], true, 0]];
for (const [name, owner, inside, parts] of failures) test("an object while a release " + name, () => {
    const { program, int32 } = start(), file = program.record("File", { handle: int32 }), pair = program.record("Pair", { file, size: int32 });
    const hook = program.code();
    hook.input(file, "change");
    program.cleanup(file, [], hook.done("close"));
    const next = program.external("next", "./provided.mjs", [], int32), code = program.code(), one = code.input(file), other = code.input(file);
    const made = code.local(pair), [slot, ...position] = owner(made, other), place = [slot, ...position.map(at => field(at, file))];
    const exits = [];
    const call = () => {
        const value = code.callExternal(next, [], code.temporary(int32));
        exits.push([code.last(), "failed", [{ place: inside ? [other] : place, type: file }]]);
        return value;
    };
    const write = () => {
        code.begin(made);
        if (inside) call();
        code.write([made, field(0, file)], code.move(code.temporary(file), [one]));
        code.write([made, field(1, int32)], call());
        code.complete(made);
    };
    code.scope(write);
    code.facts({ exits: [exits] });
    assert.equal(program.literals(code.done("make")), parts);
});

test("two branches can complete the same object", async () => {
    const { program, pixel, int32 } = start();
    const code = program.code(), a = code.input(int32), b = code.input(int32), made = code.local(pixel);
    code.begin(made);
    const side = (first, second) => () => {
        code.write([made, field(0, int32)], first);
        code.write([made, field(1, int32)], second);
        code.complete(made);
    };
    code.choose([code.compare(code.temporary(program.truth), "less", [a], [b])], side(a, b), side(b, a));
    finish(code, "sorted", pixel, code.move(code.temporary(pixel), [made]));
    const { api } = await run(program);
    assert.deepEqual([api.sorted(1, 2), api.sorted(5, 2)], [{ red: 1, blue: 2 }, { red: 2, blue: 5 }]);
});

test("a branch can leave before all fields are written", async () => {
    const { program, pixel, int32 } = start();
    const code = program.code(), a = code.input(int32), other = code.input(pixel), made = code.local(pixel), out = code.output(pixel);
    code.begin(made);
    code.write([made, field(0, int32)], a);
    const less = code.compare(code.temporary(program.truth), "less", [a], 3);
    code.choose([less], () => code.write([made, field(1, int32)], a), () => code.leave(out, code.move(code.temporary(pixel), [other])));
    code.complete(made);
    code.leave(out, code.move(code.temporary(pixel), [made]));
    code.done("make", out);
    const { text, api } = await run(program), given = { red: 9, blue: 9 };
    assert.deepEqual([api.make(1, given), api.make(3, given)], [{ red: 1, blue: 1 }, given]);
    assert.match(text, /void 0/);
});

test("two objects that are built at the same time are not mixed", async () => {
    const { program, pixel, int32 } = start();
    const pair = program.record("Pair", { a: pixel, b: pixel });
    const code = program.code(), inputs = [1, 2, 3, 4].map(() => code.input(int32)), a = code.local(pixel), b = code.local(pixel);
    code.begin(a);
    code.begin(b);
    code.write([a, field(0, int32)], inputs[0]);
    code.write([b, field(0, int32)], inputs[1]);
    code.write([a, field(1, int32)], inputs[2]);
    code.write([b, field(1, int32)], inputs[3]);
    code.complete(a);
    code.complete(b);
    const both = build(code, code.local(pair), [code.move(code.temporary(pixel), [a]), code.move(code.temporary(pixel), [b])]);
    finish(code, "make", pair, code.move(code.temporary(pair), [both]));
    const { api } = await run(program);
    assert.deepEqual(api.make(1, 2, 3, 4), { a: { red: 1, blue: 3 }, b: { red: 2, blue: 4 } });
});

// The body of a constructor: it builds its result and ends with a return.
const constructors = {
    "all fields in order": [(code, made, a, b, int32) => {
        code.write([made, field(0, int32)], a);
        code.write([made, field(1, int32)], code.compute(code.temporary(int32), "Add", [a], [b]));
        code.end();
    }, [2, 5], /return \{ red: \S+, blue: /],
    "each field in a scope of its own": [(code, made, a, b, int32) => {
        code.scope(() => code.write([made, field(0, int32)], a));
        code.scope(() => code.write([made, field(1, int32)], code.compute(code.temporary(int32), "Add", [a], [b])));
        code.scope(() => code.end());
    }, [2, 5], /return \{ red: \S+, blue: /],
    "the last field in a finalizer": [(code, made, a, b, int32) => {
        code.write([made, field(0, int32)], a);
        code.protect(() => code.end(), undefined, () => code.write([made, field(1, int32)], b));
    }, [2, 3], /void 0/],
    "a field that a finalizer writes again": [(code, made, a, b, int32) => {
        code.protect(() => {
            code.begin(made);
            code.write([made, field(0, int32)], a);
            code.write([made, field(1, int32)], a);
            code.end();
        }, undefined, () => code.write([made, field(1, int32)], b));
    }, [2, 3], /void 0/, true],
    "a return before a field is written again": [(code, made, a, b, int32) => {
        code.write([made, field(0, int32)], a);
        code.write([made, field(1, int32)], a);
        code.choose([code.compare(code.temporary(code.program.truth), "less", [b], [a])], () => code.end(), () => {});
        code.write([made, field(1, int32)], b);
        code.end();
    }, [2, 3], /void 0/],
};
for (const [name, [write, [red, blue], shape, begins]] of Object.entries(constructors)) test("a constructor with " + name, async () => {
    const { program, pixel, int32 } = start();
    const code = program.code(), a = code.input(int32), b = code.input(int32), made = code.output(pixel);
    if (!begins) code.begin(made);
    write(code, made, a, b, int32);
    code.done("make", made);
    const { text, api } = await run(program);
    assert.deepEqual(api.make(2, 3), { red, blue });
    assert.deepEqual(Object.keys(api.make(2, 3)), ["red", "blue"]);
    assert.match(text, shape);
});

test("a constructor that releases a local before the return names its values first", async () => {
    const { program, pixel, int32 } = start(), file = program.record("File", { handle: int32 });
    const seen = program.external("seen", "./provided.mjs", [int32], program.nothing), hook = program.code(), it = hook.input(file, "change");
    hook.callExternal(seen, [hook.copy(hook.temporary(int32), [it, target(file), field(0, int32)])]);
    program.cleanup(file, [], hook.done("close"));
    const code = program.code(), one = code.input(file), made = code.output(pixel);
    code.begin(made);
    for (const position of [0, 1]) code.write([made, field(position, int32)], code.copy(code.temporary(int32), [one, field(0, int32)]));
    code.facts({ root: [[code.end(), "left", [{ place: [one], type: file }]]] });
    code.done("make", made);
    const { text, api } = await run(program, "export const all = []; export function seen(value) { all.push(value); }");
    const file1 = { handle: 4 };
    assert.deepEqual(api.make(file1), { red: 4, blue: 4 });
    assert.doesNotMatch(text, /void 0/);
});

test("an object without fields, and one that nothing uses", async () => {
    const { program, pixel, int32 } = start();
    const none = program.record("None", {}), code = program.code(), red = code.input(int32);
    const empty = build(code, code.local(none), []);
    build(code, code.local(pixel), [red, red]);
    finish(code, "make", none, code.move(code.temporary(none), [empty]));
    assert.deepEqual((await run(program)).api.make(1), {});
});

// Arrays.

test("an array of bytes is a Uint8Array, any other one an ordinary array", async () => {
    const { program, pixel, int32 } = start();
    const { text: words, truth, absence, float64 } = program, code = program.code(), first = code.input(int32), word = code.input(words);
    const all = program.record("All", {
        numbers: program.array(int32, 2), names: program.array(words, 2), zeros: program.array(float64, 3), off: program.array(truth, 2),
        gone: program.array(program.union(pixel, absence), 2), none: program.array(words, 0), nothing: program.array(int32, 0), bytes: program.array(program.uint8, 2),
    });
    const array = (type, elements) => code.items(code.temporary(type), elements);
    const parts = [array(program.array(int32, 2), [first, { constant: program.number(7) }]), array(program.array(words, 2), [word, { constant: program.textValue("b") }]),
        code.fill(code.temporary(program.array(float64, 3))), code.fill(code.temporary(program.array(truth, 2))),
        code.fill(code.temporary(program.array(program.union(pixel, absence), 2))), code.fill(code.temporary(program.array(words, 0))),
        array(program.array(int32, 0), []), array(program.array(program.uint8, 2), [{ constant: program.number(200, "uint8") }, { constant: program.number(0, "uint8") }])];
    finish(code, "make", all, code.move(code.temporary(all), [build(code, code.local(all), parts)]));
    const { api } = await run(program);
    assert.deepEqual(api.make(3, "a"), { numbers: [3, 7], names: ["a", "b"], zeros: [0, 0, 0], off: [false, false],
        gone: [null, null], none: [], nothing: [], bytes: Uint8Array.of(200, 0) });
});

test("an array of a type without a zero value is not filled", () => {
    const { program } = start();
    const code = program.code(), row = program.array(program.text, 2);
    finish(code, "make", row, code.fill(code.temporary(row)));
    assert.throws(() => program.files(), /no zero value/);
});

// Unions.

test("a value that is written in a scope and used after it is a constant", async () => {
    const program = new Program(), { int32 } = program, code = program.code(), value = code.input(int32), local = code.local(int32);
    code.scope(() => code.write([local], code.compute(code.temporary(int32), "Add", [value], [value])));
    finish(code, "twice", int32, code.compute(code.temporary(int32), "Add", [local], [local]));
    const { api, text } = await run(program);
    assert.equal(api.twice(3), 12);
    assert.doesNotMatch(text, /let /);
});

test("a test of a place without arms is answered by its type", async () => {
    const program = new Program(), { int32, text: words, truth } = program;
    const next = program.external("next", "./provided.mjs", [], int32);
    for (const [name, arm] of [["same", int32], ["other", words]]) {
        const code = program.code(), value = code.input(int32);
        finish(code, name, truth, code.testArm(code.temporary(truth), [value], arm));
        const called = program.code();
        finish(called, name + "Call", truth, called.testArm(called.temporary(truth), [called.callExternal(next, [], called.temporary(int32))], arm));
    }
    const { api } = await run(program, "export const calls = []; export function next() { calls.push(1); return 4; }");
    assert.deepEqual([api.same(1), api.other(1), api.sameCall(), api.otherCall()], [true, false, true, false]);
    const { calls } = await import(folder + "/case" + number + "/provided.mjs");
    assert.equal(calls.length, 2);
});

test("a test that names no arm is false, and its value is still computed", async () => {
    const program = new Program(), { int32, text: words, truth } = program;
    const plain = program.union(int32, words), tagged = program.union(int32, program.record("Point", { x: int32 }), program.record("Size", { x: int32 }));
    for (const [name, type] of [["plain", plain], ["tagged", tagged]]) {
        const next = program.external(name + "Next", "./provided.mjs", [], type);
        const code = program.code(), value = code.input(type);
        finish(code, name, truth, code.testArm(code.temporary(truth), [value], null));
        const called = program.code();
        finish(called, name + "Call", truth, called.testArm(called.temporary(truth), [called.callExternal(next, [], called.temporary(type))], null));
    }
    const { api } = await run(program, "export const calls = []; export const plainNext = () => { calls.push(1); return 4; }, taggedNext = plainNext;");
    assert.deepEqual([api.plain(1), api.tagged(1), api.plainCall(), api.taggedCall()], [false, false, false, false]);
    const { calls } = await import(folder + "/case" + number + "/provided.mjs");
    assert.equal(calls.length, 2);
});

test("a value gets the tag of its arm, also from a union without tags", async () => {
    const { program, pixel, int32 } = start();
    const { text: words, absence, float64 } = program;
    const narrow = program.union(int32, words, absence), wide = program.union(int32, float64, words, absence), plain = program.union(pixel, absence);
    const convert = (name, from, to) => {
        const code = program.code(), value = code.input(from);
        finish(code, name, to, code.widen(code.temporary(to), from, value));
    };
    convert("whole", int32, wide);
    convert("word", words, wide);
    convert("each", narrow, wide);
    convert("same", pixel, plain);
    const { api } = await run(program), { tag } = api.whole(4);
    assert.deepEqual(api.whole(4), { tag, value: 4 });
    assert.deepEqual([api.each(4), api.each("a"), api.each(null)], [{ tag, value: 4 }, api.word("a"), null]);
    assert.equal(api.word("a").value, "a");
    assert.notEqual(api.word("a").tag, tag);
    const one = { red: 1, blue: 2 };
    assert.equal(api.same(one), one);
});

test("a union with tags is computed once if its value comes from a call", async () => {
    const { program, int32 } = start();
    const { text: words, float64 } = program, narrow = program.union(int32, words), wide = program.union(int32, float64, words);
    const next = program.external("next", "./provided.mjs", [], narrow), take = program.external("take", "./provided.mjs", [int32, wide], int32);
    const code = program.code(), first = program.external("first", "./provided.mjs", [], int32);
    const one = code.callExternal(first, [], code.temporary(int32));
    const all = code.widen(code.temporary(wide), narrow, code.callExternal(next, [], code.temporary(narrow)));
    finish(code, "make", int32, code.callExternal(take, [one, all], code.temporary(int32)));
    const { api } = await run(program, `let list = []; export function first() { list.push("first"); return 1; }
        export function next() { list.push("next"); return "a"; } export function take(one, all) { list.push(all.value); return list.join() === "first,next,a" ? 1 : 0; }`);
    assert.equal(api.make(), 1);
});

// Interfaces.

function shapes(program, change) {
    const { int32 } = program, seen = program.view();
    const kinds = ["Circle", "Square"].map((name, position) => {
        const type = program.record(name, { size: int32 }), code = program.code(), it = code.input(type, change ? "change" : "read"), by = code.input(int32);
        if (change) code.write([it, target(type), field(0, int32)], by);
        const sum = code.compute(code.temporary(int32), "Add", [it, target(type), field(0, int32)], position === 0 ? [by] : 100);
        return { type, member: finish(code, "draw", int32, sum) };
    });
    return { seen, kinds, deliveries: kinds.map(({ type, member }) => program.delivery(type, seen, [member])) };
}

test("a call through an interface finds the function in the table of the class", async () => {
    const program = new Program(), { int32 } = program, { seen, kinds, deliveries } = shapes(program, false);
    const callee = program.code(), it = callee.input(seen, "read"), by = callee.input(int32);
    const draw = finish(callee, "call", int32, callee.callMember(0, [it, by], callee.temporary(int32)));
    kinds.forEach(({ type }, position) => {
        const code = program.code(), one = code.input(type, "read"), by = code.input(int32);
        const shown = code.show(code.temporary(seen, "read"), deliveries[position], one, "read");
        finish(code, "show" + position, int32, code.call(draw, [shown, by], code.temporary(int32)));
    });
    const { text, api } = await run(program);
    assert.deepEqual([api.show0({ size: 3 }, 4), api.show1({ size: 3 }, 4)], [7, 103]);
    assert.match(text, /function Circle_view\(value\) \{\n    this\.value = value;\n\}/);
    assert.match(text, /Circle_view\.prototype = \{ draw: draw, release: null \};/);
    assert.match(text, /(\$?\w+)\.draw\(\1\.value, /);
});

test("R465: a call through an interface that no class has is emitted and never runs", async () => {
    const program = new Program(), { int32 } = program, seen = program.view();
    const code = program.code(), it = code.input(seen, "read"), by = code.input(int32);
    finish(code, "call", int32, code.callMember(0, [it, by], code.temporary(int32)));
    const { text, api } = await run(program);
    assert.equal(typeof api.call, "function");
    assert.match(text, /\.member_0\(/);
});

test("an interface value that a function returns is computed once", async () => {
    const program = new Program(), { int32 } = program, { seen, kinds, deliveries } = shapes(program, false), { type } = kinds[0];
    const next = program.external("next", "./provided.mjs", [], int32), make = program.code();
    const circle = build(make, make.local(type), [make.callExternal(next, [], make.temporary(int32))]);
    const shown = make.show(make.temporary(seen), deliveries[0], make.move(make.temporary(type), [circle]), "value");
    const made = finish(make, "make", seen, shown), code = program.code(), row = program.array(int32, 2);
    const parts = [code.callExternal(next, [], code.temporary(int32)),
        code.callMember(0, [code.call(made, [], code.temporary(seen)), { constant: program.number(100) }], code.temporary(int32))];
    finish(code, "all", row, code.items(code.temporary(row), parts));
    const { api } = await run(program, "let count = 0; export function next() { return count += 1; }");
    assert.deepEqual([...api.all()], [1, 102]);
    assert.deepEqual([...api.all()], [3, 104]);
});

test("the names in a table are different, and none is release", async () => {
    const program = new Program(), { int32 } = program, type = program.record("Lock", {}), seen = program.view();
    const members = ["release", "read", "read"].map((name, position) => {
        const code = program.code();
        code.input(type, "read");
        return finish(code, name, int32, code.copy(code.temporary(int32), [code.compute(code.temporary(int32), "Add", position, 1)]));
    });
    const delivery = program.delivery(type, seen, members);
    const code = program.code(), it = code.input(type, "read");
    const shown = () => code.show(code.temporary(seen, "read"), delivery, it, "read");
    const parts = [0, 1, 2].map(position => code.callMember(position, [shown()], code.temporary(int32)));
    const row = program.array(int32, 3);
    finish(code, "all", row, code.items(code.temporary(row), parts));
    const { text, api } = await run(program);
    assert.deepEqual([...api.all({})], [1, 2, 3]);
    assert.match(text, /\{ release_1: release, read: read\w*, read_1: read\w*, release: null \}/);
});

test("a value that is replaced through an interface has a base, and the key if there are several", async () => {
    for (const several of [false, true]) {
        const { program, pixel, int32 } = start(), seen = program.view(), row = program.array(pixel, 2);
        const member = program.code(), it = member.input(pixel, "change"), from = member.input(pixel);
        member.write([it, target(pixel)], from);
        const delivery = program.delivery(pixel, seen, [member.done("replace")]);
        const code = program.code(), rows = code.input(row, "change"), at = code.input(int32), next = code.input(pixel);
        const show = place => code.show(code.temporary(seen, "change"), delivery, code.loan(place, pixel));
        code.callMember(0, [show([rows, target(row), element(at, pixel)]), next]);
        const own = code.local(pixel);
        code.copy(own, [next]);
        if (several) code.callMember(0, [show([own]), next]);
        finish(code, "change", pixel, code.move(code.temporary(pixel), [own]));
        // Two callers of a loan for reading: the value goes into an array.
        const reader = program.code(), one = reader.input(pixel, "read");
        reader.show(reader.temporary(seen, "read"), delivery, one, "read");
        reader.done("read");
        const { text, api } = await run(program), list = [{ red: 1, blue: 1 }, { red: 2, blue: 2 }], added = { red: 9, blue: 9 };
        assert.deepEqual(api.change(list, 1, added), added);
        assert.deepEqual(list, [{ red: 1, blue: 1 }, added]);
        assert.match(text, /this\.key = key;/);
        api.read(added);
    }
});

test("an interface that owns its value sees the value that replaces it", async () => {
    for (const several of [false, true]) {
        const { program, pixel, int32 } = start(), seen = program.view();
        const member = program.code(), it = member.input(pixel, "change"), from = member.input(pixel);
        member.write([it, target(pixel)], from);
        const replace = member.done("replace"), getter = program.code(), one = getter.input(pixel, "read");
        const delivery = program.delivery(pixel, seen, [replace, finish(getter, "red", int32, getter.copy(getter.temporary(int32), [one, target(pixel), field(0, int32)]))]);
        const code = program.code(), first = code.input(pixel), next = code.input(pixel);
        if (several) {
            // A second caller with another key.
            const other = program.code(), row = program.array(pixel, 1), rows = other.input(row, "change"), at = other.input(int32), given = other.input(pixel);
            other.callMember(0, [other.show(other.temporary(seen, "change"), delivery, other.loan([rows, target(row), element(at, pixel)], pixel)), given]);
            other.done("other");
        }
        const shown = code.show(code.local(seen), delivery, first, "value");
        const red = () => code.callMember(1, [code.lend(code.temporary(seen, "read"), [shown], "read")], code.temporary(int32));
        const before = red();
        code.callMember(0, [code.loan([shown], seen), next]);
        finish(code, "run", int32, code.compute(code.temporary(int32), "Add", [red()], [before]));
        const { text, api } = await run(program);
        assert.equal(api.run({ red: 1, blue: 0 }, { red: 20, blue: 0 }), 21);
        assert.equal(/_view\(\[.*\], 0\)/.test(text), several);
    }
});

// Constants.

test("an object that never changes is one constant of the module, any other is new at each use", async () => {
    const { program, pixel, int32 } = start();
    const other = program.record("Other", { from: pixel, count: int32 });
    const small = program.aggregate(pixel, [program.number(1), program.number(-2)]);
    const values = { fixed: [pixel, small], changed: [other, program.aggregate(other, [small, program.number(3)])] };
    for (const [name, [type, constant]] of Object.entries(values)) {
        const code = program.code(), out = code.output(type);
        code.writeConstant([out], constant);
        code.end();
        code.done(name, out);
    }
    const code = program.code(), it = code.input(other, "change");
    code.write([it, target(other), field(1, int32)], code.compute(code.temporary(int32), "Add", 1, 1));
    code.done("change");
    const { text, api } = await run(program);
    assert.deepEqual([api.fixed(), api.changed()], [{ red: 1, blue: -2 }, { from: { red: 1, blue: -2 }, count: 3 }]);
    assert.equal(api.fixed(), api.fixed());
    assert.notEqual(api.changed(), api.changed());
    assert.match(text, /const constant = \{ red: 1, blue: -2 \};/);
});

test("constants of every kind", async () => {
    const { program, pixel, int32 } = start();
    const { text: words, absence, float64, truth } = program;
    const wide = program.union(int32, float64, words, absence), plain = program.union(int32, words, absence), action = program.callable([int32], int32);
    const add = program.code(), a = add.input(int32);
    const callee = finish(add, "increment", int32, add.compute(add.temporary(int32), "Add", [a], 1));
    const outside = program.external("double", "./provided.mjs", [int32], int32);
    const row = program.array(int32, 3), one = program.number(1), word = program.textValue("a\"b\n");
    const all = program.record("All", { row, wide, word: wide, none: wide, plain, truth, call: action, other: action });
    const parts = [program.aggregate(row, [one, program.number(-1), one]), program.aggregate(wide, [one]), program.aggregate(wide, [word]),
        program.aggregate(wide, [program.absent()]), program.aggregate(plain, [one]), program.truthValue(true),
        program.functionValue(action, callee), program.externalValue(action, outside)];
    const constant = program.constant("table", all, program.aggregate(all, parts));
    const code = program.code();
    finish(code, "get", all, code.constant(code.temporary(all, "read"), constant), "read");
    const arrow = program.code();
    finish(arrow, "apply", int32, arrow.callConstant(parts[6], [{ constant: one }], arrow.temporary(int32)));
    const { text, api } = await run(program, "export function double(value) { return value * 2; }"), it = api.get();
    assert.deepEqual([it.row, it.wide.value, it.word.value, it.none, it.plain, it.truth], [[1, -1, 1], 1, "a\"b\n", null, 1, true]);
    assert.notEqual(it.wide.tag, it.word.tag);
    assert.deepEqual([it.call(4), it.other(4), api.apply()], [5, 8, 2]);
    assert.equal(api.get(), it);
    assert.match(text, /const table = \{/);
});

test("an array that is mostly zero is written with its changes only", async () => {
    const { program, int32 } = start();
    const { text: words, absence, truth } = program, optional = program.union(words, absence);
    const big = program.array(int32, 100000), flags = program.array(truth, 40), names = program.array(optional, 40);
    const constants = {
        zeros: [big, program.filled(big, {})], numbers: [big, program.filled(big, { 5: program.number(1), 99999: program.number(-2) })],
        flags: [flags, program.filled(flags, { 39: program.truthValue(true) })],
        names: [names, program.filled(names, { 3: program.aggregate(optional, [program.textValue("three")]) })],
    };
    for (const [name, [type, value]] of Object.entries(constants)) {
        const table = program.constant(name, type, value), code = program.code();
        finish(code, name + "Of", type, code.constant(code.temporary(type, "read"), table), "read");
    }
    const { text, api } = await run(program);
    const expected = (length, zero, changes) => Object.assign(Array(length).fill(zero), changes);
    assert.deepEqual(api.zerosOf(), expected(100000, 0, {}));
    assert.deepEqual(api.numbersOf(), expected(100000, 0, { 5: 1, 99999: -2 }));
    assert.deepEqual(api.flagsOf(), expected(40, false, { 39: true }));
    assert.deepEqual(api.namesOf(), expected(40, null, { 3: "three" }));
    assert.match(text, /change\(new Array\(100000\)\.fill\(0\), \[5, 99999\], \[1, -2\]\)/);
    assert.ok(text.length < 2000);
});

test("a module imports functions and constants of another one", async () => {
    const { program, int32 } = start();
    const base = program.constant("base", int32, program.number(5)), code = program.code();
    const get = finish(code, "get", int32, code.constant(code.temporary(int32), base));
    program.module("second");
    const other = program.code();
    const sum = other.compute(other.temporary(int32), "Add", [other.call(get, [], other.temporary(int32))], [other.constant(other.temporary(int32), base)]);
    const twice = finish(other, "get", int32, sum);
    const third = program.code();
    finish(third, "last", int32, third.call(twice, [], third.temporary(int32)));
    const { texts } = await run(program), api = await import(folder + "/case" + number + "/module1.mjs");
    assert.deepEqual([api.get(), api.last()], [10, 10]);
    assert.match(texts[1], /import \{ .*base.* \} from "\.\/module0\.mjs";/);
});

// Calls and loans.

test("a loan is passed as the object, as a base with a known key, or as both", async () => {
    const { program, pixel, int32 } = start(), row = program.array(int32, 3);
    const one = setter(program, pixel), many = setter(program);
    const code = program.code(), it = code.input(pixel), list = code.input(row, "change"), at = code.input(int32), value = code.input(int32);
    const next = build(code, code.local(pixel), [value, value]);
    code.call(one, [code.loan([it], pixel), code.move(code.temporary(pixel), [next])]);
    code.call(many, [code.loan([it, field(1, int32)], int32), at]);
    code.call(many, [code.loan([list, target(row), element(at, int32)], int32), value]);
    finish(code, "change", pixel, code.move(code.temporary(pixel), [it]));
    const { api } = await run(program), numbers = [0, 0, 0];
    assert.deepEqual(api.change({ red: 1, blue: 1 }, numbers, 2, 8), { red: 8, blue: 2 });
    assert.deepEqual([...numbers], [0, 0, 8]);
});

test("a returned loan brings its key back, also through functions, function values and interfaces", async () => {
    const { program, int32 } = start(), row = program.array(int32, 3), seen = program.view(), box = program.record("Box", { row });
    const set = setter(program), find = program.code(), list = find.input(row, "change"), at = find.input(int32);
    const inner = finish(find, "find", int32, find.loan([list, target(row), element(at, int32)], int32), "change");
    const pass = program.code(), through = pass.input(row, "change"), place = pass.input(int32);
    const again = pass.call(inner, [pass.loan([through, target(row)], row), place], pass.temporary(int32, "change"));
    const outer = finish(pass, "pass", int32, again, "change");
    const action = program.callable([[row, "change"], int32], int32, "change");
    const member = program.code(), self = member.input(box, "change"), index = member.input(int32);
    const shown = program.delivery(box, seen, [finish(member, "at", int32, member.loan([self, target(box), field(0, row), element(index, int32)], int32), "change")]);
    const ways = {
        direct: (code, it) => code.call(outer, [code.loan([it, target(box), field(0, row)], row), { constant: program.number(1) }], code.temporary(int32, "change")),
        value: (code, it) => code.callConstant(program.functionValue(action, outer), [code.loan([it, target(box), field(0, row)], row), { constant: program.number(1) }],
            code.temporary(int32, "change")),
        member: (code, it) => code.callMember(0, [code.show(code.temporary(seen, "change"), shown, code.loan([it, target(box)], box)), { constant: program.number(1) }],
            code.temporary(int32, "change")),
    };
    for (const [name, call] of Object.entries(ways)) {
        const code = program.code(), it = code.input(box, "change"), value = code.input(int32);
        code.call(set, [call(code, it), value]);
        const kept = code.local(int32, "change");
        code.write([kept], call(code, it));
        code.call(set, [code.loan([code.input(box, "change"), target(box), field(0, row), element(value, int32)], int32), { constant: program.number(4) }]);
        code.write([kept, target(int32)], code.compute(code.temporary(int32), "Add", [kept, target(int32)], 1));
        call(code, it);
        code.done(name);
    }
    const { text, api } = await run(program);
    assert.doesNotMatch(text, /^ {4}.*\)\[keys\[0\]\];$/m, "nothing reads through a loan that is not used");
    for (const name of Object.keys(ways)) {
        const one = { row: [0, 0, 0] }, other = { row: [0, 0, 0] };
        api[name](one, 2, other);
        assert.deepEqual([[...one.row], [...other.row]], [[0, 3, 0], [0, 0, 4]], name);
    }
});

test("a function of the platform gets a base and a key, and returns them the same way", async () => {
    const { program, pixel, int32 } = start();
    const change = program.external("change", "./provided.mjs", [[int32, "change"], int32]);
    const choose = program.external("choose", "./provided.mjs", [[pixel, "change"]], int32, "change");
    const code = program.code(), it = code.input(pixel);
    code.callExternal(change, [code.loan([it, field(1, int32)], int32), { constant: program.number(3) }]);
    code.callExternal(change, [code.callExternal(choose, [code.loan([it], pixel)], code.temporary(int32, "change")), { constant: program.number(4) }]);
    code.callExternal(choose, [code.loan([it], pixel)]);
    finish(code, "run", pixel, code.move(code.temporary(pixel), [it]));
    const { api } = await run(program, `export function change(base, key, value) { base[key] = value; }
        export function choose(base, key, out) { out[0] = "red"; return base[key]; }`);
    assert.deepEqual(api.run({ red: 0, blue: 0 }), { red: 4, blue: 3 });
});

test("a loan in a field keeps its key when the field is copied into a slot", async () => {
    const { program, pixel, int32 } = start(), set = setter(program);
    const cursor = program.record("Cursor", { at: [int32, "change"], other: int32 });
    const code = program.code(), it = code.input(pixel, "change"), count = code.input(int32);
    for (const [position, value] of [[0, 5], [1, 6]]) {
        const made = code.local(cursor);
        code.begin(made);
        code.write([made, field(0, int32)], code.loan([it, target(pixel), field(position, int32)], int32));
        code.write([made, field(1, int32)], count);
        code.complete(made);
        code.call(set, [code.loan([made, field(0, int32), target(int32)], int32), { constant: program.number(value) }]);
        code.call(set, [code.move(code.temporary(int32, "change"), [made, field(0, int32)]), code.compute(code.temporary(int32), "Add", [it, target(pixel), field(position, int32)], 10)]);
    }
    code.done("run");
    const { text, api } = await run(program), one = { red: 0, blue: 0 };
    api.run(one, 1);
    assert.deepEqual(one, { red: 15, blue: 16 });
    assert.doesNotMatch(text, /void 0/);
});

// Resources.

test("shared owners, atomic values and errors use the runtime", async () => {
    const { program, pixel, int32 } = start();
    const { int64, uint8, truth, text: words } = program, shared = program.shared(pixel), weak = program.weak(pixel);
    const code = program.code(), one = code.input(pixel);
    const owner = code.builtIn("shared", shared, [one], code.local(shared));
    const watcher = code.builtIn("weaken", shared, [code.lend(code.temporary(shared, "read"), [owner], "read")], code.temporary(weak));
    const again = code.builtIn("upgrade", weak, [watcher], code.temporary(program.union(shared, program.absence)));
    finish(code, "share", program.union(shared, program.absence), again);
    const cells = { int32, int64, uint8, truth };
    for (const [name, type] of Object.entries(cells)) {
        const cell = program.atomic(type), code = program.code(), first = code.input(type), next = code.input(type);
        const both = program.record("Both" + name, { old: type, now: type });
        const made = code.builtIn("atomic", cell, [first], code.local(cell)), at = () => code.lend(code.temporary(cell, "read"), [made], "read");
        const old = code.builtIn("load", cell, [at()], code.temporary(type));
        code.builtIn("store", cell, [at(), next]);
        const now = code.builtIn("load", cell, [at()], code.temporary(type));
        finish(code, name, both, code.move(code.temporary(both), [build(code, code.local(both), [old, now])]));
    }
    const failure = program.failure(), thrown = program.code(), message = thrown.input(words);
    finish(thrown, "failure", failure, thrown.builtIn("error", failure, [message], thrown.temporary(failure)));
    const { api } = await run(program), value = { red: 1, blue: 2 }, handle = api.share(value);
    assert.equal(handle.value, value);
    assert.equal(handle.owners, 2);
    assert.deepEqual([api.int32(-1, 5), api.int64(-1n, 1n << 62n), api.uint8(255, 0), api.truth(true, false), api.truth(false, true)],
        [{ old: -1, now: 5 }, { old: -1n, now: 1n << 62n }, { old: 255, now: 0 }, { old: true, now: false }, { old: false, now: true }]);
    assert.ok(api.failure("no") instanceof Error);
    assert.equal(api.failure("no").message, "no");
});

test("a value comes back from shared memory as it was", async () => {
    const { program, pixel, int32 } = start();
    const { int64, uint8, float64, truth, absence } = program, other = program.record("Other", { red: int32 });
    const choice = program.union(pixel, other, truth, absence), either = program.union(int32, absence), none = program.array(int32, 0);
    const all = program.record("All", { small: uint8, wide: int64, whole: int32, real: float64, yes: truth, gone: absence, numbers: program.array(uint8, 3),
        pixels: program.array(pixel, 2), choice, either, other: choice, last: choice, none, fixed: program.array(either, 2) });
    for (const [name, type] of Object.entries({ all, int32, truth, choice })) {
        const mutex = program.mutex(type), guard = program.guard(type), code = program.code(), first = code.input(type);
        const made = code.builtIn("mutex", mutex, [first], code.local(mutex));
        const held = code.builtIn("lock", mutex, [code.lend(code.temporary(mutex, "read"), [made], "read")], code.temporary(guard));
        finish(code, name, guard, held);
    }
    const values = { small: 200, wide: -(1n << 60n), whole: -7, real: 0.1, yes: true, gone: null, numbers: Uint8Array.of(1, 2, 255),
        pixels: [{ red: 1, blue: -2 }, { red: 3, blue: 4 }], either: 9, none: [], fixed: [null, 5] };
    // The tags are known from the output, because `widen` writes them.
    for (const [name, type] of Object.entries({ pixel, other, truth, absence })) {
        const code = program.code(), value = code.input(type);
        finish(code, name + "Choice", choice, code.widen(code.temporary(choice), type, value));
    }
    const { text } = await run(program), { Worker } = await import("node:worker_threads");
    const source = `import { parentPort, workerData } from "node:worker_threads"; import * as api from "file://${folder}/case${number}/module0.mjs";
        const value = { ...workerData, choice: api.pixelChoice({ red: 5, blue: 6 }), other: api.otherChoice({ red: 7 }), last: api.absenceChoice(null) };
        const back = api.all(value).value;
        parentPort.postMessage({ value, back, keys: Object.keys(back), whole: [api.int32(-3).value, api.truth(true).value, api.truth(false).value],
            arms: [api.choice(api.truthChoice(true)).value, api.choice(null).value, api.truthChoice(true)] });`;
    const worker = new Worker(new URL("data:text/javascript," + encodeURIComponent(source)), { workerData: values });
    const { value, back, keys, whole, arms } = await new Promise((done, failed) => worker.once("message", done).once("error", failed));
    assert.deepEqual(back, value);
    assert.equal(back.last, null);
    assert.deepEqual(keys, ["small", "wide", "whole", "real", "yes", "gone", "numbers", "pixels", "choice", "either", "other", "last", "none", "fixed"]);
    assert.deepEqual(whole, [-3, true, false]);
    assert.deepEqual(arms.slice(0, 2), [arms[2], null]);
    assert.match(text, /"Lock", site, 3, 7\)/);
});

test("a constant without parts is written in place, and a name of the module needs no second one", async () => {
    const { program, int32 } = start();
    const either = program.union(int32, program.text), base = program.constant("base", int32, program.number(5));
    const plain = program.code(), out = plain.output(either);
    plain.writeConstant([out], program.aggregate(either, [program.number(7)]));
    plain.end();
    plain.done("plain", out);
    const take = program.external("take", "./provided.mjs", [int32, int32], int32), code = program.code(), a = code.input(int32);
    const inputs = [code.constant(code.temporary(int32), base), code.compute(code.temporary(int32), "Add", [a], 1)];
    finish(code, "sum", int32, code.callExternal(take, inputs, code.temporary(int32)));
    const { text, api } = await run(program, "export function take(left, right) { return left + right; }");
    assert.deepEqual([api.plain(), api.sum(2)], [7, 8]);
    assert.match(text, /return 7;/);
    assert.match(text, /return take\(base, \$\d+\);/);
});

test("a loan that comes from two fields has the key of the one it comes from", async () => {
    const { program, pixel, int32 } = start(), set = setter(program);
    const cursor = program.record("Cursor", { first: [int32, "change"], second: [int32, "change"], third: int32 });
    const body = program.code(), at = body.input(pixel, "change"), next = body.input(int32), count = body.input(int32), slot = body.local(cursor), both = body.local(int32, "change");
    const loan = position => body.loan([at, target(pixel), field(position, int32)], int32);
    body.begin(slot);
    body.write([slot, field(0, int32)], loan(0));
    body.write([slot, field(1, int32)], loan(1));
    body.write([slot, field(2, int32)], count);
    body.complete(slot);
    for (const position of [0, 1]) {
        body.move(both, [slot, field(position, int32)]);
        body.call(set, [body.loan([both, target(int32)], int32), body.compute(body.temporary(int32), "Add", [next], position)]);
    }
    const direct = body.move(body.local(int32, "change"), [slot, field(0, int32)]);
    const sum = body.compute(body.temporary(int32), "Add", [direct, target(int32)], [direct, target(int32)]);
    finish(body, "run", int32, sum);
    const { api } = await run(program), one = { red: 0, blue: 0 };
    assert.equal(api.run(one, 5, 0), 10);
    assert.deepEqual(one, { red: 5, blue: 6 });
});

test("a write into the arm of a union without tags changes the variable", async () => {
    const program = new Program(), { int32, text } = program, choice = program.union(int32, text), code = program.code(), out = code.output(int32);
    const value = code.local(choice);
    code.write([value], code.widen(code.temporary(choice), int32, { constant: program.number(4) }));
    code.writeConstant([value, arm(int32)], program.number(7));
    code.leave(out, code.copy(code.temporary(int32), [value, arm(int32)]));
    program.entry("run", code.done("run", out));
    const { api } = await run(program);
    assert.equal(api.run(), 7);
});
