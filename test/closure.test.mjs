import assert from "node:assert/strict";
import { test } from "node:test";
import { arm, element, field, Program, target } from "./program/build.mjs";
import { run } from "./program/run.mjs";

function start() {
    const program = new Program(), { int32 } = program;
    return { program, int32, pixel: program.record("Pixel", { red: int32, blue: int32 }),
        reads: program.callable([], int32), takes: program.callable([int32]) };
}

const value = (code, place, type = code.types[place[0]]) => code.copy(code.temporary(type), place);
const add = (code, left, right) => code.compute(code.temporary(code.program.int32), "Add", left, right);

// () => it + 1, or with a loan of the number
function reader(program, content = "value", place = it => [it], type = program.int32) {
    const code = program.code(), it = code.captured(type, content), out = code.output(program.int32);
    code.leave(out, add(code, content === "value" ? place(it) : [it, target(type), ...place(it).slice(1)], 1));
    return code.doneClosure(out);
}

// n => { it = it + n; }
function counter(program, content = "change") {
    const code = program.code(), it = code.captured(program.int32, content), n = code.input(program.int32);
    const place = content === "value" ? [it] : [it, target(program.int32)];
    code.write(place, add(code, place, [n]));
    return code.doneClosure();
}

// A function that ends with this value.
function finish(code, name, from, type = code.types[from], content = "value") {
    const out = code.output(type, content);
    code.leave(out, from);
    return code.done(name, out, type, content);
}

// set(it, number): replaces what the loan refers to.
function setter(program, type = program.int32) {
    const code = program.code(), it = code.input(type, "change"), from = code.input(type);
    code.write([it, target(type)], from);
    return code.done("set");
}

test("a loan of a variable is the variable", async () => {
    const { program, int32, takes, reads } = start();
    const count = counter(program), look = reader(program, "read");
    const code = program.code(), first = code.input(int32), sum = code.local(int32), named = code.local(takes);
    code.write([sum], value(code, [first]));
    code.close(named, count, [[code.loan([sum], int32), [sum]]]);
    for (const number of [2, 3]) code.callValue(named, [{ constant: program.number(number) }]);
    const again = code.local(reads);
    code.close(again, look, [[code.lend(code.temporary(int32, "read"), [sum], "read"), [sum]]]);
    finish(code, "sum", add(code, [code.callValue(again, [], code.temporary(int32))], [sum]));
    const { text, api } = await run(program);
    assert.equal(api.sum(10), 31);
    assert.match(text, /let \$2;/);
    assert.doesNotMatch(text, /\[|const \$\d+ = \$\d+;/);
});

test("an input that a closure assigns keeps its variable", async () => {
    const { program, int32, takes } = start(), count = counter(program);
    const code = program.code(), sum = code.input(int32), named = code.local(takes);
    code.close(named, count, [[code.loan([sum], int32), [sum]]]);
    // The value before the call is needed after it.
    const before = value(code, [sum]);
    code.callValue(named, [{ constant: program.number(5) }]);
    finish(code, "both", add(code, [before], [sum]));
    const { api } = await run(program);
    assert.equal(api.both(1), 7);
});

test("the place of a loan keeps its base and its index", async () => {
    const { program, int32, takes } = start(), row = program.array(int32, 3), rows = program.record("Rows", { inside: row });
    const count = counter(program);
    const code = program.code(), it = code.input(rows, "change"), index = code.local(int32), named = code.local(takes);
    code.writeConstant([index], program.number(1));
    const place = [it, target(rows), field(0, row), element(index, int32)];
    code.close(named, count, [[code.loan(place, int32), place]]);
    code.writeConstant([index], program.number(2));
    code.callValue(named, [{ constant: program.number(5) }]);
    code.callValue(named, [{ constant: program.number(5) }]);
    code.write([it, target(rows), field(0, row), element(index, int32)], value(code, [index]));
    code.done("change");
    const { text, api } = await run(program), given = { inside: [1, 1, 1] };
    api.change(given);
    assert.deepEqual(given.inside, [1, 11, 2]);
    assert.match(text, /\$1\.inside\[\$\d+\] = /);
});

test("an index that is computed for the loan gets a constant", async () => {
    const { program, int32, takes } = start(), row = program.array(int32, 3), count = counter(program);
    const code = program.code(), it = code.input(row, "change"), n = code.input(int32), named = code.local(takes);
    const place = [it, target(row), element(add(code, [n], 1), int32)];
    code.close(named, count, [[code.loan(place, int32), place]]);
    code.callValue(named, [{ constant: program.number(5) }]);
    code.done("change");
    const { api } = await run(program), given = [1, 1, 1];
    api.change(given, 1);
    assert.deepEqual(given, [1, 1, 6]);
});

test("a copy that nobody changes uses the variable", async () => {
    const { program, int32, reads } = start(), look = reader(program);
    const code = program.code(), n = code.input(int32);
    finish(code, "later", close(code, reads, look, n));
    const { text, api } = await run(program);
    assert.equal(api.later(4)(), 5);
    assert.match(text, /return \(\) => \{\n\s+const \$\d+ = \$1 \+ 1;/);
});

test("a copy of a variable that changes later is a value of its own", async () => {
    const { program, int32, reads } = start(), look = reader(program);
    const code = program.code(), n = code.input(int32), named = code.local(reads);
    code.close(named, look, [[value(code, [n]), [n]]]);
    code.writeConstant([n], program.number(100));
    finish(code, "sum", add(code, [code.callValue(named, [], code.temporary(int32))], [n]));
    const { api } = await run(program);
    assert.equal(api.sum(4), 105);
});

test("a closure that changes its own copy does not change the original", async () => {
    const { program, int32 } = start(), counts = program.callable([], int32);
    const body = program.code(), own = body.captured(int32), out = body.output(int32);
    body.write([own], add(body, [own], 1));
    body.leave(out, value(body, [own]));
    const next = body.doneClosure(out);
    const code = program.code(), n = code.input(int32), named = code.local(counts), both = program.array(int32, 3);
    code.close(named, next, [[value(code, [n]), [n]]]);
    const calls = [0, 1].map(() => code.callValue(named, [], code.temporary(int32)));
    finish(code, "row", code.items(code.temporary(both), [...calls, value(code, [n])]));
    const { api } = await run(program);
    assert.deepEqual([...api.row(7)], [8, 9, 7]);
});

// A new closure with a copy of the variable.
function close(code, type, body, from) {
    const copy = value(code, [from]);
    return code.close(code.temporary(type), body, [[copy, [from]]]);
}

test("every round of a loop has its own variable", async () => {
    const { program, int32, reads } = start(), look = reader(program), three = program.array(reads, 3);
    const code = program.code(), index = code.local(int32), row = code.local(three);
    code.writeConstant([index], program.number(0));
    code.items(row, [0, 1, 2].map(() => close(code, reads, look, index)));
    code.loop(mark => {
        code.choose([code.compare(code.temporary(program.truth), "less", [index], 3)], () => {}, () => code.break(mark));
        code.write([row, element(index, reads)], close(code, reads, look, index));
    }, () => code.write([index], add(code, [index], 1)));
    finish(code, "rows", code.move(code.temporary(three), [row]));
    const { api } = await run(program);
    assert.deepEqual(api.rows().map(read => read()), [1, 2, 3]);
});

test("a copy of an object that changes is another object, a moved one is the same", async () => {
    const { program, int32, pixel, reads } = start();
    const look = reader(program, "value", it => [it, field(0, int32)], pixel);
    const copies = program.code(), it = copies.input(pixel), named = copies.local(reads);
    copies.close(named, look, [[value(copies, [it]), [it]]]);
    copies.writeConstant([it, field(0, int32)], program.number(50));
    finish(copies, "copied", add(copies, [copies.callValue(named, [], copies.temporary(int32))], [it, field(0, int32)]));
    const moves = program.code(), given = moves.input(pixel);
    finish(moves, "moved", moves.close(moves.temporary(reads), look, [[moves.move(moves.temporary(pixel), [given]), [given]]]));
    const { text, api } = await run(program), one = { red: 1, blue: 2 };
    assert.equal(api.copied(one), 52);
    assert.equal(api.moved(one)(), 51);
    assert.match(text, /const \$\d+ = copy\(/);
});

test("a closure that lends its place to a function that replaces it", async () => {
    const { program, int32, takes } = start(), set = setter(program);
    const whole = program.code(), it = whole.captured(int32, "change"), n = whole.input(int32);
    whole.call(set, [whole.loan([it, target(int32)], int32), value(whole, [n])]);
    const lends = whole.doneClosure();
    const held = program.code(), own = held.captured(int32), more = held.input(int32), out = held.output(int32);
    held.call(set, [held.loan([own], int32), add(held, [own], [more])]);
    held.leave(out, value(held, [own]));
    const keeps = held.doneClosure(out), counts = program.callable([int32], int32);
    const row = program.array(int32, 2);
    const code = program.code(), sum = code.local(int32), named = code.local(takes);
    code.writeConstant([sum], program.number(1));
    code.close(named, lends, [[code.loan([sum], int32), [sum]]]);
    code.callValue(named, [{ constant: program.number(8) }]);
    finish(code, "variable", value(code, [sum]));
    const field0 = program.code(), rows = field0.input(row, "change"), index = field0.input(int32), sets = field0.local(takes);
    const place = [rows, target(row), element(index, int32)];
    field0.close(sets, lends, [[field0.loan(place, int32), place]]);
    field0.callValue(sets, [{ constant: program.number(8) }]);
    field0.done("element");
    const copy = program.code(), from = copy.input(int32);
    finish(copy, "own", close(copy, counts, keeps, from));
    const { text, api } = await run(program), given = [0, 0];
    assert.equal(api.variable(), 8);
    api.element(given, 1);
    assert.deepEqual(given, [0, 8]);
    const adds = api.own(3);
    assert.deepEqual([adds(2), adds(2)], [5, 7]);
    assert.match(text, /const \$\d+ = \[\$1\];/);
});

test("a closure in a closure uses the same place", async () => {
    const { program, int32, takes } = start(), count = counter(program);
    const middle = program.code(), it = middle.captured(int32, "change"), n = middle.input(int32), inner = middle.local(takes);
    middle.close(inner, count, [[middle.loan([it, target(int32)], int32), [it, target(int32)]]]);
    middle.callValue(inner, [value(middle, [n])]);
    middle.callValue(inner, [value(middle, [n])]);
    const twice = middle.doneClosure();
    const code = program.code(), sum = code.local(int32), named = code.local(takes);
    code.writeConstant([sum], program.number(1));
    code.close(named, twice, [[code.loan([sum], int32), [sum]]]);
    code.callValue(named, [{ constant: program.number(5) }]);
    finish(code, "variable", value(code, [sum]));
    const row = program.array(int32, 2);
    const other = program.code(), rows = other.input(row, "change"), index = other.input(int32), sets = other.local(takes);
    const place = [rows, target(row), element(index, int32)];
    other.close(sets, twice, [[other.loan(place, int32), place]]);
    other.callValue(sets, [{ constant: program.number(3) }]);
    other.done("element");
    const { api } = await run(program), given = [1, 1];
    assert.equal(api.variable(), 11);
    api.element(given, 1);
    assert.deepEqual(given, [1, 7]);
});

test("a loan that a variable holds goes into a closure", async () => {
    const { program, int32, takes, pixel } = start(), count = counter(program);
    const code = program.code(), it = code.input(pixel, "change"), kept = code.local(int32, "change"), named = code.local(takes);
    code.lend(kept, [it, target(pixel), field(0, int32)]);
    code.close(named, count, [[code.move(code.temporary(int32, "change"), [kept]), [kept]]]);
    // The variable gets another loan. The closure has the first one.
    code.lend(kept, [it, target(pixel), field(1, int32)]);
    code.callValue(named, [{ constant: program.number(3) }]);
    code.write([kept, target(int32)], add(code, [kept, target(int32)], 100));
    code.done("change");
    const { api } = await run(program), given = { red: 1, blue: 2 };
    api.change(given);
    assert.deepEqual(given, { red: 4, blue: 102 });
});

test("a closure keeps the object of a variable that gets another one", async () => {
    const { program, int32, pixel, takes } = start(), red = field(0, int32);
    const body = program.code(), it = body.captured(pixel, "change"), n = body.input(int32), place = [it, target(pixel), red];
    body.write(place, add(body, place, [n]));
    const adds = body.doneClosure();
    const code = program.code(), one = code.input(pixel, "change"), two = code.input(pixel, "change"), kept = code.local(pixel, "change"), named = code.local(takes);
    code.lend(kept, [one, target(pixel)]);
    code.close(named, adds, [[code.move(code.temporary(pixel, "change"), [kept]), [kept]]]);
    code.lend(kept, [two, target(pixel)]);
    code.callValue(named, [{ constant: program.number(3) }]);
    code.write([kept, target(pixel), red], add(code, [kept, target(pixel), red], 100));
    code.done("change");
    const { api } = await run(program), first = { red: 1, blue: 0 }, second = { red: 1, blue: 0 };
    api.change(first, second);
    assert.deepEqual([first.red, second.red], [4, 101]);
});

test("a closure in a closure keeps its place if the outer one goes on", async () => {
    const { program, int32, takes } = start(), row = program.array(int32, 2), count = counter(program), rows = program.record("Rows", { first: row, second: row });
    // it is a row. The inner closure takes it[index], then the index and the row change.
    const body = program.code(), it = body.captured(row, "change"), other = body.input(rows, "change"), index = body.local(int32), inner = body.local(takes);
    body.writeConstant([index], program.number(1));
    const place = [it, target(row), element(index, int32)];
    body.close(inner, count, [[body.loan(place, int32), place]]);
    body.writeConstant([index], program.number(0));
    body.callValue(inner, [{ constant: program.number(5) }]);
    body.write([it], body.loan([other, target(rows), field(1, row)], row));
    body.callValue(inner, [{ constant: program.number(5) }]);
    body.write([it, target(row), element(index, int32)], value(body, [index]));
    const whole = body.doneClosure(), action = program.callable([[rows, "change"]]);
    const code = program.code(), all = code.input(rows, "change"), more = code.input(rows, "change"), named = code.local(action), from = [all, target(rows), field(0, row)];
    code.close(named, whole, [[code.loan(from, row), from]]);
    code.callValue(named, [code.loan([more, target(rows)], rows)]);
    code.done("change");
    const { api } = await run(program), given = { first: [1, 1], second: [1, 1] }, next = { first: [1, 1], second: [1, 1] };
    api.change(given, next);
    assert.deepEqual([given, next], [{ first: [1, 11], second: [1, 1] }, { first: [1, 1], second: [0, 1] }]);
});

test("a closure in a closure keeps an object if the index or the variable changes", async () => {
    const { program, int32, pixel, takes } = start(), row = program.array(pixel, 2), red = field(0, int32), action = program.callable([[pixel, "change"]]);
    const adds = program.code(), own = adds.captured(pixel, "change"), n = adds.input(int32), sum = [own, target(pixel), red];
    adds.write(sum, add(adds, sum, [n]));
    const add5 = adds.doneClosure();
    const inner = (body, place) => body.close(body.local(takes), add5, [[body.loan(place, pixel), place]]);
    const call = (body, named) => body.callValue(named, [{ constant: program.number(5) }]);
    // The place is it[index], and the index changes.
    const turns = program.code(), it = turns.captured(row, "change"), index = turns.local(int32);
    turns.input(pixel, "change");
    turns.writeConstant([index], program.number(1));
    const first = inner(turns, [it, target(row), element(index, pixel)]);
    turns.writeConstant([index], program.number(0));
    call(turns, first);
    turns.write([it, target(row), element(index, pixel), red], value(turns, [index]));
    // The place is what the variable refers to, and the variable gets another loan.
    const moves = program.code(), held = moves.captured(pixel, "change"), other = moves.input(pixel, "change"), second = inner(moves, [held, target(pixel)]);
    moves.write([held], moves.loan([other, target(pixel)], pixel));
    call(moves, second);
    moves.write([held, target(pixel), red], add(moves, [held, target(pixel), red], 100));
    const all = [[turns.doneClosure(), row, "turn"], [moves.doneClosure(), pixel, "move"]];
    for (const [body, type, name] of all) {
        const code = program.code(), from = code.input(type, "change"), more = code.input(pixel, "change"), named = code.local(action);
        code.close(named, body, [[code.loan([from, target(type)], type), [from, target(type)]]]);
        code.callValue(named, [code.loan([more, target(pixel)], pixel)]);
        code.done(name);
    }
    const { api } = await run(program), one = () => ({ red: 1, blue: 0 }), pixels = [one(), one()], [from, more] = [one(), one()];
    api.turn(pixels, one());
    assert.deepEqual(pixels.map(pixel => pixel.red), [0, 6]);
    api.move(from, more);
    assert.deepEqual([from.red, more.red], [6, 101]);
});

test("a closure uses an object that is only in a temporary", async () => {
    const { program, int32, pixel, takes } = start(), body = program.code(), it = body.captured(pixel, "change"), n = body.input(int32), place = [it, target(pixel), field(0, int32)];
    body.write(place, add(body, place, [n]));
    const adds = body.doneClosure(), makes = program.callable([], pixel);
    const code = program.code(), make = code.input(makes), made = code.callValue(make, [], code.temporary(pixel)), named = code.local(takes);
    code.close(named, adds, [[code.loan([made], pixel), [made]]]);
    for (let count = 0; count < 2; count += 1) code.callValue(named, [{ constant: program.number(5) }]);
    code.done("change");
    const { api } = await run(program), all = [];
    api.change(() => { all.push({ red: 1, blue: 0 }); return all.at(-1); });
    assert.deepEqual(all, [{ red: 11, blue: 0 }]);
});

test("a closure can put another loan into its variable", async () => {
    const { program, int32, pixel } = start(), both = program.callable([[pixel, "change"]]);
    const body = program.code(), it = body.captured(int32, "change"), other = body.input(pixel, "change");
    body.write([it, target(int32)], add(body, [it, target(int32)], 1));
    body.write([it], body.loan([other, target(pixel), field(1, int32)], int32));
    body.write([it, target(int32)], add(body, [it, target(int32)], 10));
    const moves = body.doneClosure();
    const code = program.code(), one = code.input(pixel, "change"), two = code.input(pixel, "change"), named = code.local(both);
    const place = [one, target(pixel), field(0, int32)];
    code.close(named, moves, [[code.loan(place, int32), place]]);
    code.callValue(named, [code.loan([two, target(pixel)], pixel)]);
    code.callValue(named, [code.loan([one, target(pixel)], pixel)]);
    code.done("change");
    const { api } = await run(program), first = { red: 0, blue: 0 }, second = { red: 0, blue: 0 };
    api.change(first, second);
    assert.deepEqual([first, second], [{ red: 1, blue: 10 }, { red: 0, blue: 11 }]);
});

test("a closure returns a loan with a key", async () => {
    const { program, int32 } = start(), row = program.array(int32, 2), finds = program.callable([int32], int32, "change");
    const body = program.code(), it = body.captured(row, "change"), index = body.input(int32), out = body.output(int32, "change");
    body.leave(out, body.loan([it, target(row), element(index, int32)], int32));
    const find = body.doneClosure(out, "change"), set = setter(program);
    const code = program.code(), rows = code.input(row, "change"), named = code.local(finds);
    code.close(named, find, [[code.loan([rows, target(row)], row), [rows, target(row)]]]);
    code.call(set, [code.callValue(named, [{ constant: program.number(1) }], code.temporary(int32, "change")), { constant: program.number(9) }]);
    code.done("change");
    const { api } = await run(program), given = [1, 1];
    api.change(given);
    assert.deepEqual(given, [1, 9]);
});

// What a task delivers.
const outcome = task => new Promise(resolve => task.take(resolve));

test("a closure that is a task uses its captures after it waited", async () => {
    const { program, int32 } = start(), task = program.task(int32), starts = program.callable([task], task), count = program.record("Count", { sum: int32 });
    program.cleanup(task);
    const body = program.code().suspends("task"), it = body.captured(int32, "change"), other = body.input(task), out = body.output(int32);
    const got = body.temporary(int32), sum = [it, target(int32)];
    body.await(body.move(body.temporary(task), [other]), got);
    body.write(sum, add(body, sum, [got]));
    body.leave(out, value(body, sum, int32));
    const work = body.doneClosure(out);
    const code = program.code(), row = code.input(count, "change"), given = code.input(task), named = code.local(starts);
    const place = [row, target(count), field(0, int32)];
    code.close(named, work, [[code.loan(place, int32), place]]);
    finish(code, "begin", code.callValue(named, [code.move(code.temporary(task), [given])], code.temporary(task)));
    const { api } = await run(program), counts = { sum: 5 };
    let receive;
    const running = api.begin(counts, { take(consumer) { receive = consumer; }, close() {} });
    assert.equal(counts.sum, 5);
    receive({ ok: true, value: 7 });
    assert.equal((await outcome(running)).value, 12);
    assert.equal(counts.sum, 12);
});

// Closures that own things. `end` reports the number of a file.
function owners() {
    const base = start(), { program, int32 } = base, log = program.record("Log", { text: int32 }), file = program.record("File", { log: [log, "change"], number: int32 });
    const hook = program.code(), it = hook.input(file, "change"), number = value(hook, [it, target(file), field(1, int32)], int32);
    hook.write([it, target(file), field(0, log), target(log), field(0, int32)], number);
    program.cleanup(file, [], hook.done("end"));
    const task = program.task(int32), action = program.callable([]);
    for (const type of [task, action]) program.cleanup(type);
    return { ...base, log, file, task, action };
}
// A function that owns its input and releases it.
function drop(program, type, name = "drop") {
    const code = program.code(), it = code.input(type);
    code.scope(() => code.end());
    code.facts({ exits: [[], [[code.last() - 1, "left", [{ place: [it], type }]]]] });
    return code.done(name);
}
// A closure that owns one value of each type and does nothing.
function holds(program, action, types, name = "make") {
    const body = program.code();
    for (const type of types) body.captured(type);
    const nothing = body.doneClosure(), code = program.code(), given = types.map(type => code.input(type));
    const captures = given.map((slot, at) => [code.move(code.temporary(types[at]), [slot]), [slot]]);
    finish(code, name, code.close(code.temporary(action), nothing, captures));
}
function host() {
    const trace = [], log = { set text(number) { trace.push(number); } };
    return {
        file: number => ({ log, number }),
        task: (number, broken = false) => ({ close() { trace.push(number); if (broken) throw new Error("closing " + number); } }),
        seen(act) { trace.length = 0; let failure = []; try { act(); } catch (error) { failure = [error.message]; } return [...trace, ...failure]; },
    };
}

test("a closure releases what it owns, the last capture first", async () => {
    const { program, int32, file, task, action } = owners();
    holds(program, action, [file, int32, task, file]);
    drop(program, action);
    const { text, api } = await run(program), { file: one, task: job, seen } = host();
    assert.deepEqual(seen(() => api.drop(api.make(one(1), 0, job(2), one(3)))), [3, 2, 1]);
    assert.deepEqual(seen(() => api.drop(api.make(one(1), 0, job(2, true), one(3)))), [3, 2, 1, "closing 2"]);
    assert.match(text, /\.release = \(\) => \{/);
});

test("a closure without anything to release has no release", async () => {
    const { program, int32, file, action } = owners(), body = program.code();
    body.captured(file, "change");
    const nothing = body.doneClosure(), code = program.code(), it = code.input(file, "change");
    finish(code, "lent", code.close(code.temporary(action), nothing, [[code.loan([it, target(file)], file), [it, target(file)]]]));
    holds(program, action, [int32], "plain");
    holds(program, action, [file], "owner");
    drop(program, action);
    const { api } = await run(program), { file: one, seen } = host(), plain = api.plain(1);
    assert.equal("release" in plain, false);
    assert.equal("release" in api.lent(one(5)), false);
    assert.deepEqual(seen(() => { api.drop(plain); api.drop(api.owner(one(4))); }), [4]);
});

test("a released value releases the closures inside it", async () => {
    const { program, int32, file, action } = owners();
    const holder = program.record("Holder", { first: action, number: int32, second: action }), two = program.array(action, 2), maybe = program.union(action, program.absence);
    program.cleanup(holder, [[2, action], [0, action]]);
    program.cleanup(two, [["elements", action]]);
    program.cleanup(maybe, [["arm", action]]);
    holds(program, action, [file]);
    holds(program, action, [action, file], "outer");
    for (const [name, type] of Object.entries({ action, holder, two, maybe })) drop(program, type, name);
    const { api } = await run(program), { file: one, seen } = host(), make = number => api.make(one(number));
    assert.deepEqual(seen(() => api.action(api.outer(make(1), one(2)))), [2, 1]);
    assert.deepEqual(seen(() => api.holder({ first: make(1), number: 0, second: make(2) })), [2, 1]);
    assert.deepEqual(seen(() => api.two([make(1), make(2)])), [2, 1]);
    assert.deepEqual(seen(() => { api.maybe(null); api.maybe(make(1)); }), [1]);
});

test("a closure releases the object that it has at the end", async () => {
    const { program, int32, file, log } = owners(), takes = program.callable([int32]);
    program.cleanup(takes);
    const set = setter(program, file);
    for (const boxed of [false, true]) {
        const body = program.code(), it = body.captured(file), n = body.input(int32), made = body.local(file), to = body.temporary(log, "change");
        body.lend(to, [it, field(0, log), target(log)]);
        body.begin(made);
        body.write([made, field(0, log)], to);
        body.write([made, field(1, int32)], value(body, [n]));
        body.complete(made);
        const next = body.move(body.temporary(file), [made]);
        if (boxed) body.call(set, [body.loan([it], file), next]);
        else body.write([it], next);
        const replaces = body.doneClosure(), code = program.code(), from = code.input(file);
        finish(code, boxed ? "boxed" : "plain", code.close(code.temporary(takes), replaces, [[code.move(code.temporary(file), [from]), [from]]]));
    }
    drop(program, takes);
    const { api } = await run(program), { file: one, seen } = host();
    for (const name of ["plain", "boxed"]) {
        const replace = api[name](one(1));
        assert.deepEqual(seen(() => { replace(5); replace(6); api.drop(replace); }), [6]);
    }
});

test("a closure can have a scope and a closure of its own that is released", async () => {
    const { program, file, action } = owners(), inner = program.code();
    inner.captured(file);
    const holding = inner.doneClosure(), body = program.code(), from = body.input(file), named = body.local(action), takes = program.callable([file]);
    body.scope(() => {
        body.close(named, holding, [[body.move(body.temporary(file), [from]), [from]]]);
        body.callValue(named, []);
        body.end();
    });
    body.facts({ exits: [[], [[body.last() - 1, "left", [{ place: [named], type: action }]]]] });
    const work = body.doneClosure(), code = program.code();
    finish(code, "make", code.close(code.temporary(takes), work, []));
    const { api } = await run(program), { file: one, seen } = host();
    assert.deepEqual(seen(() => { const work = api.make(); work(one(1)); work(one(2)); }), [1, 2]);
});
