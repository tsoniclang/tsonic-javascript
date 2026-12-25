import assert from "node:assert/strict";
import { before, test } from "node:test";
import { element, field, load, Program, target } from "../program/build.mjs";

before(load);

// A program with a class of two numbers.
function start() {
    const program = new Program();
    const pixel = program.record("Pixel", { red: program.int32, blue: program.int32 });
    return { program, pixel, int32: program.int32 };
}

// function set(it: mut<int32>) { it = value; }
function setter(program, type = program.int32) {
    const code = program.code(), it = code.input(type, "change"), from = code.input(type);
    code.write([it, target(type)], from);
    return { set: code.done("set"), it };
}

test("a union needs a tag if two arms look the same", () => {
    const { program, pixel, int32 } = start();
    const other = program.record("Other", { red: int32 });
    const row = program.array(int32, 4);
    const plain = [program.union(int32, program.absence), program.union(int32, program.text), program.union(int32, program.int64),
        program.union(pixel, program.absence), program.union(pixel, program.truth, program.text)];
    const tagged = [program.union(pixel, other), program.union(int32, program.float64), program.union(pixel, row),
        program.union(pixel, other, program.absence)];
    const layout = program.layout();
    for (const type of plain) assert.equal(layout.tagged(type), false);
    for (const type of tagged) assert.equal(layout.tagged(type), true);
    const tags = [pixel, other, int32, program.float64, row].map(type => layout.tag(type));
    assert.equal(new Set(tags).size, 5);
    assert.equal(tags.includes(0), false);
    assert.equal(layout.tag(program.absence), 0);
    assert.equal(layout.tag(program.text), 0);
});

test("a type is fixed if its objects are only written while they are built", () => {
    const { program, pixel, int32 } = start();
    const line = program.record("Line", { from: pixel, to: pixel });
    const code = program.code(), red = code.input(int32), made = code.local(pixel);
    code.begin(made);
    code.write([made, field(0, int32)], red);
    code.write([made, field(1, int32)], red);
    code.complete(made);
    code.done("make");
    const layout = program.layout();
    assert.equal(layout.fixed(pixel), true);
    assert.equal(layout.fixed(line), true);
});

// A constructor whose object is written again after a return.
function constructor(program, pixel, int32, between) {
    const code = program.code(), red = code.input(int32), made = code.output(pixel);
    code.begin(made);
    for (const position of [0, 1]) code.write([made, field(position, int32)], red);
    between(code, made);
    code.write([made, field(0, int32)], red);
    code.end();
    code.done("make", made);
}

test("a type is fixed if its constructor writes a field after an early return", () => {
    const { program, pixel, int32 } = start();
    constructor(program, pixel, int32, (code, made) => {
        code.choose([code.compare(code.temporary(program.truth), "equal", 1, 2)], () => code.end(), () => {});
    });
    assert.equal(program.layout().fixed(pixel), true);
});

const changes = {
    "a write in a constructor that has copied the object": (program, pixel, int32) =>
        constructor(program, pixel, int32, (code, made) => code.copy(code.local(pixel), [made])),
    "a write in a constructor that has lent the object": (program, pixel, int32) =>
        constructor(program, pixel, int32, (code, made) => code.lend(code.local(pixel, "read"), [made], "read")),
    "a write after the object is complete": (program, pixel, int32) => {
        const code = program.code(), red = code.input(int32), made = code.local(pixel);
        code.begin(made);
        code.write([made, field(0, int32)], red);
        code.write([made, field(1, int32)], red);
        code.complete(made);
        code.write([made, field(0, int32)], red);
        code.done("change");
    },
    "a write through a loan": (program, pixel, int32) => {
        const code = program.code(), it = code.input(pixel, "change"), red = code.input(int32);
        code.write([it, target(pixel), field(0, int32)], red);
        code.done("change");
    },
    "a loan of a field for change": (program, pixel, int32) => {
        const code = program.code(), it = code.input(pixel);
        code.loan([it, field(0, int32)], int32);
        code.done("change");
    },
    "a comparison of identities": (program, pixel) => {
        const code = program.code(), left = code.input(pixel, "read"), right = code.input(pixel, "read");
        code.identity(code.temporary(program.truth), [left, target(pixel)], [right, target(pixel)]);
        code.done("same");
    },
    "an export that gets one": (program, pixel) => {
        const code = program.code();
        code.input(pixel, "read");
        program.entry("show", code.done("show"));
    },
    "an export that gets a function with one": (program, pixel) => {
        const code = program.code();
        code.input(program.callable([[pixel, "read"]]));
        program.entry("each", code.done("each"));
    },
    "an export that gets an interface in front of it": (program, pixel) => {
        const member = program.code(), seen = program.view();
        member.input(pixel, "read");
        program.delivery(pixel, seen, [member.done("member")]);
        const code = program.code();
        code.input(seen, "read");
        program.entry("show", code.done("show"));
    },
    "an export that gets an interface with a member that returns one": (program, pixel, int32) => {
        const owner = program.record("Owner", { count: int32 }), member = program.code(), seen = program.view();
        member.input(owner, "read");
        program.delivery(owner, seen, [member.done("member", member.output(pixel))]);
        const code = program.code();
        code.input(seen, "read");
        program.entry("show", code.done("show"));
    },
};
for (const [name, change] of Object.entries(changes)) test(`a type is not fixed after ${name}`, () => {
    const { program, pixel, int32 } = start();
    const line = program.record("Line", { from: pixel, to: pixel });
    const other = program.record("Other", { red: int32 });
    change(program, pixel, int32);
    const layout = program.layout();
    assert.equal(layout.fixed(pixel), false);
    assert.equal(layout.fixed(line), false, "a type that contains it");
    assert.equal(layout.fixed(other), true, "an unrelated type");
});

// What outside code sees: the declared type decides whether it may change the object.
const seen = {
    "a class with readonly fields only": [(program, small) => program.record("Outer", { from: small }, true), true],
    "a union of such classes": [(program, small) => program.record("Outer", { from: program.union(small, program.absence) }, true), true],
    "a class with an array in a readonly field": [(program, small) => program.record("Outer", { from: program.array(small, 2) }, true), false],
    "a class with a field that is not readonly": [(program, small) => program.record("Outer", { from: small }), false],
    "a class with a changeable value in a readonly field": [(program, small, pixel) => program.record("Outer", { from: pixel, other: small }, true), false],
};
for (const [name, [make, fixed]] of Object.entries(seen)) test("outside code sees " + name, () => {
    const { program, pixel, int32 } = start();
    const small = program.record("Small", { red: int32 }, true), outer = make(program, small, pixel);
    const code = program.code();
    code.input(outer, "read");
    program.entry("show", code.done("show"));
    const layout = program.layout();
    assert.equal(layout.fixed(outer), fixed);
    assert.equal(layout.fixed(small), true, "what is inside");
});

test("a write to the outer object leaves the inner type fixed", () => {
    const { program, pixel } = start();
    const line = program.record("Line", { from: pixel, to: pixel });
    const code = program.code(), it = code.input(line, "change"), from = code.input(pixel);
    code.write([it, target(line), field(0, pixel)], from);
    code.done("change");
    const layout = program.layout();
    assert.equal(layout.fixed(pixel), true);
    assert.equal(layout.fixed(line), false);
});

test("a write into an object under construction changes the object inside it", () => {
    const { program, pixel, int32 } = start();
    const line = program.record("Line", { from: pixel });
    const code = program.code(), from = code.input(pixel), red = code.input(int32), made = code.local(line);
    code.begin(made);
    code.write([made, field(0, pixel)], from);
    code.write([made, field(0, pixel), field(0, int32)], red);
    code.complete(made);
    code.done("make");
    assert.equal(program.layout().fixed(pixel), false);
});

test("a release does something because of a hook, a resource or a part", () => {
    const { program, pixel, int32 } = start();
    const file = program.record("File", { handle: int32 });
    const pair = program.record("Pair", { file, pixel });
    const job = program.task(int32), holder = program.record("Holder", { job }), counted = program.shared(pixel);
    const code = program.code();
    code.input(file, "change");
    const close = code.done("close");
    program.cleanup(file, [], close);
    program.cleanup(pair, [[0, file]]);
    program.cleanup(job);
    program.cleanup(holder, [[0, job]]);
    program.cleanup(counted);
    const layout = program.layout();
    for (const type of [file, pair, job, holder, counted]) assert.equal(layout.releases(type), true);
    assert.equal(layout.releases(pixel), false);
    for (const type of [job, holder]) assert.equal(layout.throws(type), true);
    for (const type of [file, pair, counted]) assert.equal(layout.throws(type), false);
});

for (const owns of [true, false]) test(`a function type ${owns ? "releases" : "does not release"} because of its closures`, () => {
    const { program, pixel, int32 } = start();
    const file = program.record("File", { handle: int32 }), action = program.callable([]);
    const holder = program.record("Holder", { action });
    const hook = program.code();
    hook.input(file, "change");
    program.cleanup(file, [], hook.done("close"));
    program.cleanup(action);
    program.cleanup(holder, [[0, action]]);
    const type = owns ? file : pixel;
    const body = program.code();
    body.captured(type);
    const arrow = body.doneClosure();
    const code = program.code(), from = code.input(type);
    code.close(code.local(action), arrow, [[code.move(code.temporary(type), [from]), [from]]]);
    code.done("make");
    const layout = program.layout();
    assert.equal(layout.releases(action), owns);
    assert.equal(layout.releases(holder), owns);
});

test("a loan is the object if only fields are written", () => {
    const { program, pixel, int32 } = start();
    const code = program.code(), it = code.input(pixel, "change"), red = code.input(int32);
    code.write([it, target(pixel), field(0, int32)], red);
    const advance = code.done("advance");
    const caller = program.code(), slot = caller.local(pixel);
    caller.call(advance, [caller.loan([slot], pixel), caller.temporary(int32)]);
    const outer = caller.done("caller");
    const layout = program.layout();
    assert.equal(layout.addressed(advance, it), false);
    assert.equal(layout.boxed(outer, slot), false);
});

test("a loan has an address if the referent is replaced, also by a function further on", () => {
    const { program, pixel, int32 } = start();
    const { set, it } = setter(program);
    const middle = program.code(), through = middle.input(int32, "change");
    middle.call(set, [middle.loan([through, target(int32)], int32), middle.temporary(int32)]);
    const pass = middle.done("pass");
    const caller = program.code(), one = caller.local(pixel);
    caller.call(pass, [caller.loan([one, field(1, int32)], int32)]);
    const outer = caller.done("caller");
    const layout = program.layout();
    for (const [body, slot] of [[set, it], [pass, through]]) {
        assert.equal(layout.addressed(body, slot), true);
        assert.equal(layout.key(body, slot), "blue");
    }
    assert.equal(layout.boxed(outer, one), false);
});

const keys = {
    "two fields": (code, pixel, row, int32) => [[pixel, field(0, int32)], [pixel, field(1, int32)]],
    "an element": (code, pixel, row, int32) => [[row, element(code.local(int32), int32)]],
    "a field and a slot": (code, pixel, row, int32) => [[pixel, field(0, int32)], [code.local(int32)]],
};
for (const [name, places] of Object.entries(keys)) test(`the key is passed for ${name}`, () => {
    const { program, pixel, int32 } = start();
    const { set, it } = setter(program);
    const code = program.code(), one = code.local(pixel), row = code.local(program.array(int32, 4));
    for (const place of places(code, one, row, int32)) code.call(set, [code.loan(place, int32), code.temporary(int32)]);
    code.done("caller");
    const layout = program.layout();
    assert.equal(layout.addressed(set, it), true);
    assert.equal(layout.key(set, it), null);
});

test("a slot is kept in an array if its address is passed on", () => {
    const { program, int32 } = start();
    const { set, it } = setter(program);
    const code = program.code(), slot = code.local(int32), other = code.local(int32);
    code.call(set, [code.loan([slot], int32), code.temporary(int32)]);
    const outer = code.done("caller");
    const layout = program.layout();
    assert.equal(layout.boxed(outer, slot), true);
    assert.equal(layout.boxed(outer, other), false);
    assert.equal(layout.key(set, it), "0");
});

// A closure that captures a number for change, and writes it or passes it on.
function counter(program, passes) {
    const int32 = program.int32, action = program.callable([]);
    const { set } = setter(program);
    const body = program.code(), captured = body.captured(int32, "change");
    if (passes) body.call(set, [body.loan([captured, target(int32)], int32), body.temporary(int32)]);
    else body.write([captured, target(int32)], body.temporary(int32));
    const arrow = body.doneClosure();
    const code = program.code(), count = code.local(int32);
    code.close(code.local(action), arrow, [[code.loan([count], int32), [count]]]);
    const outer = code.done("caller"), layout = program.layout();
    return layout.boxed(outer, count);
}
test("a closure assigns the variable of the function around it", () => assert.equal(counter(start().program, false), false));
test("a closure that passes the address on needs an array", () => assert.equal(counter(start().program, true), true));

test("a captured loan that a named variable holds has an address", () => {
    const { program, int32 } = start();
    const body = program.code(), captured = body.captured(int32, "change");
    body.write([captured, target(int32)], body.temporary(int32));
    const arrow = body.doneClosure();
    const code = program.code(), it = code.input(int32, "change");
    code.close(code.local(program.callable([])), arrow, [[code.loan([it, target(int32)], int32), [it, target(int32)]]]);
    const outer = code.done("caller");
    assert.equal(program.layout().addressed(outer, it), true);
});

test("all closures of one function type have the same convention", () => {
    const { program, pixel, int32 } = start();
    const action = program.callable([[pixel, "change"]]);
    const writer = program.code(), changed = writer.input(pixel, "change");
    writer.write([changed, target(pixel), field(0, int32)], writer.temporary(int32));
    const fields = writer.doneClosure();
    const replacer = program.code(), replaced = replacer.input(pixel, "change");
    replacer.write([replaced, target(pixel)], replacer.temporary(pixel));
    const whole = replacer.doneClosure();
    const code = program.code(), one = code.local(pixel);
    code.close(code.local(action), fields, []);
    const callee = code.temporary(action);
    code.close(callee, whole, []);
    code.callValue(callee, [code.loan([one], pixel)]);
    const outer = code.done("caller");
    const layout = program.layout();
    // Closures are numbered after the only instance.
    assert.equal(layout.addressed(outer + 1 + fields, changed), true);
    assert.equal(layout.addressed(outer + 1 + whole, replaced), true);
    assert.equal(layout.boxed(outer, one), true);
});

test("all classes behind one interface member have the same convention", () => {
    const { program, pixel, int32 } = start();
    const other = program.record("Other", { red: int32 }), seen = program.view();
    const members = [pixel, other].map((type, position) => {
        const code = program.code();
        code.input(type, "read");
        const it = code.input(int32, "change");
        if (position === 1) code.write([it, target(int32)], code.temporary(int32));
        return { member: code.done("member"), it };
    });
    const [first] = [pixel, other].map((type, position) => program.delivery(type, seen, [members[position].member]));
    const code = program.code(), one = code.local(pixel), count = code.local(int32), shown = code.temporary(seen, "read");
    code.show(shown, first, code.lend(code.temporary(pixel, "read"), [one], "read"), "read");
    code.callMember(0, [shown, code.loan([count], int32)]);
    const outer = code.done("caller"), layout = program.layout();
    for (const { member, it } of members) assert.equal(layout.addressed(member, it), true);
    assert.equal(layout.boxed(outer, count), true);
});

test("an export passes the key even if all callers inside use the same one", () => {
    const { program, pixel, int32 } = start();
    const { set, it } = setter(program);
    program.entry("set", set);
    const code = program.code(), one = code.local(pixel);
    code.call(set, [code.loan([one, field(0, int32)], int32), code.temporary(int32)]);
    code.done("caller");
    assert.equal(program.layout().key(set, it), null);
});

test("a loan in a field carries its address to the reader of the field", () => {
    const { program, int32 } = start();
    const cursor = program.record("Cursor", { at: [int32, "change"] });
    const code = program.code(), count = code.local(int32), made = code.local(cursor);
    code.begin(made);
    code.write([made, field(0, int32)], code.loan([count], int32));
    code.complete(made);
    code.write([made, field(0, int32), target(int32)], code.temporary(int32));
    const outer = code.done("caller");
    assert.equal(program.layout().boxed(outer, count), true);
});

// The way in which each type is counted.
function ways(worker, seen = true) {
    const { program, pixel, int32 } = start(), { text, truth } = program;
    const cell = program.atomic(int32), file = program.record("File", { cell }), action = program.callable([]), job = program.task(int32);
    const hook = program.code();
    hook.input(file, "change");
    program.cleanup(file, [], hook.done("close"));
    const holder = program.record("Holder", { job }), looks = program.record("Looks", { at: [pixel, "read"] });
    const node = program.reference("Node", { number: int32 });
    const across = {
        int32, text, truth, pixel, cell, file, lock: program.mutex(int32), array: program.array(file, 2), nested: program.shared(file),
        watcher: program.weak(pixel), maybe: program.union(pixel, program.absence), deep: program.record("Deep", { file, inner: program.shared(pixel) }),
    };
    const local = {
        action, job, holder, looks, node, view: program.view(), failure: program.failure(), steps: program.sequence(int32), guard: program.guard(int32),
        array: program.array(action, 2), nested: program.shared(holder), maybe: program.union(looks, program.absence),
        deep: program.record("Deeper", { node }),
    };
    const handles = [across, local].map(types => Object.entries(types).map(([name, type]) => [name, program.shared(type)]));
    if (seen) {
        const code = program.code();
        for (const [, type] of handles.flat()) code.input(type, "read");
        code.done("take");
    }
    if (worker) program.forWorker();
    const layout = program.layout(worker);
    return handles.map(types => Object.fromEntries(types.map(([name, type]) => [name, layout.way(type)])));
}

test("a shared value is counted across threads if code outside can have it and a copy of it in another thread is the same", () => {
    const all = (types, way) => Object.fromEntries(Object.keys(types).map(name => [name, way]));
    const [across, local] = ways(true);
    assert.deepEqual(across, all(across, "across"));
    assert.deepEqual(local, all(local, "local"));
    for (const types of [...ways(false), ...ways(true, false)]) assert.deepEqual(types, all(types, "simple"));
});

test("a mutex is in shared memory if code outside can have it and its value has a fixed size", () => {
    const { program, pixel, int32 } = start(), { text, truth, absence } = program;
    const node = program.reference("Node", { number: int32 }), held = program.record("Held", { inner: program.mutex(text) });
    const across = [int32, truth, pixel, program.union(pixel, absence), program.array(pixel, 3)];
    const local = [text, program.list(int32), node, program.callable([]), program.shared(int32), program.record("Named", { name: text })];
    const code = program.code();
    for (const type of [...across, ...local]) code.input(program.mutex(type), "read");
    code.input(program.shared(held), "read");
    code.input(program.atomic(int32), "read");
    code.done("take");
    const hidden = program.mutex(program.record("Hidden", { number: int32 })), alone = program.atomic(truth);
    const pairs = types => types.map(type => [program.mutex(type), program.guard(type)]);
    const [first, second] = [pairs(across), pairs(local)], holder = program.shared(held), cell = program.atomic(int32);
    program.forWorker();
    const layout = program.layout(true);
    for (const pair of first) assert.deepEqual(pair.map(type => layout.way(type)), ["across", "across"]);
    for (const pair of second) assert.deepEqual(pair.map(type => layout.way(type)), ["local", "local"]);
    assert.deepEqual([layout.way(holder), layout.way(cell)], ["local", "across"]);
    assert.deepEqual([layout.way(hidden), layout.way(alone)], ["simple", "simple"]);
});
