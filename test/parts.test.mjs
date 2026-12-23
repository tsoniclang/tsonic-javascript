import assert from "node:assert/strict";
import { test } from "node:test";
import { arm, element, field, Program, shared, target } from "./program/build.mjs";
import { evaluate } from "./evaluate/evaluation.mjs";
import { random, run } from "./program/run.mjs";
import * as arrays from "../src/runtime/array.mjs";
import * as bytes from "../src/runtime/bytes.mjs";

// Two classes with the field `age` at different positions. In a union with `text` beside them the members have no tag.
function people(more = []) {
    const program = new Program(), { int32, text } = program;
    const cat = program.record("Cat", { name: text, age: int32 }), person = program.record("Person", { age: int32, other: int32 });
    return { program, int32, cat, person, either: program.union(cat, person, ...more), age: shared("age", int32, [[cat, 1], [person, 0]]) };
}

// A program is used up when it is written, so the tag comes from another one.
function tagOfCat() { const { program, cat } = people(); return program.layout().tag(cat); }

test("a field that several members have is read by its name", async () => {
    const all = people(), { program, int32, either, age } = all;
    const code = program.code(), value = code.input(either, "read"), out = code.output(int32);
    code.leave(out, code.copy(code.temporary(int32), [value, target(either), age]));
    program.entry("age", code.done("age", out));
    const { api, text } = await run(program), tag = tagOfCat();
    assert.deepEqual([api.age({ tag, value: { name: "a", age: 3 } }), api.age({ tag: tag + 1, value: { age: 4, other: 5 } })], [3, 4]);
    assert.match(text, /return \S+\.value\.age;/);
});

test("a union without tags has the field itself", async () => {
    const program = new Program(), { int32, absence } = program, one = program.record("One", { x: int32 });
    const maybe = program.union(one, absence), code = program.code(), value = code.input(maybe, "change"), out = code.output(int32);
    code.writeConstant([value, target(maybe), shared("x", int32, [[one, 0]])], program.number(8));
    code.leave(out, code.copy(code.temporary(int32), [value, target(maybe), shared("x", int32, [[one, 0]])]));
    program.entry("set", code.done("set", out));
    const { api, text } = await run(program);
    const object = { x: 1 };
    assert.equal(api.set(object), 8);
    assert.equal(object.x, 8);
    assert.doesNotMatch(text, /value\.x\.value/);
});

test("a change through a loan of the field reaches the member, and a copy from before keeps its own", async () => {
    const all = people(), { program, int32, either, age } = all;
    const more = program.code(), number = more.input(int32, "change");
    more.write([number, target(int32)], more.compute(more.temporary(int32), "Add", [number, target(int32)], { constant: program.number(1) }));
    more.end();
    const grow = more.done("grow");
    const code = program.code(), value = code.input(either), out = code.output(int32), first = code.local(either), other = code.local(either);
    code.write([first], code.copy(code.temporary(either), [value]));
    code.write([other], code.copy(code.temporary(either), [first]));
    code.call(grow, [code.lend(code.temporary(int32, "change"), [first, age])]);
    code.writeConstant([other, age], program.number(50));
    const sum = code.compute(code.temporary(int32), "Multiply", [first, age], { constant: program.number(100) });
    code.leave(out, code.compute(code.temporary(int32), "Add", [sum], [other, age]));
    program.entry("both", code.done("both", out));
    const { api } = await run(program), given = { tag: tagOfCat(), value: { name: "a", age: 3 } };
    assert.equal(api.both(given), 450);
    assert.equal(given.value.age, 3);
});

const owned = count => {
    const program = new Program(), { int32 } = program, list = program.list(int32);
    return { program, int32, list, uint32: program.uint32, maybe: program.union(int32, program.absence), numbers: Array.from({ length: count }, (_, at) => ({ constant: program.number(at + 1) })) };
};
// The value of a slot with null, or 100.
function known(code, { program, int32, truth = program.truth }, slot) {
    const name = code.local(int32);
    code.choose([code.testArm(code.temporary(truth), [slot], int32)], () => code.write([name], code.copy(code.temporary(int32), [slot, arm(int32)])),
        () => code.writeConstant([name], program.number(100)));
    return name;
}

test("an object gives its fields, and what is not used is not read", async () => {
    const program = new Program(), { int32 } = program, triple = program.record("Triple", { a: int32, b: int32, c: int32 });
    for (const [name, used] of [["one", [1]], ["two", [2, 0]], ["none", []]]) {
        const code = program.code(), value = code.input(triple), out = code.output(int32);
        const parts = code.unpack(code.move(code.temporary(triple), [value]), [0, 1, 2].map(() => code.temporary(int32)));
        const sum = code.local(int32);
        code.writeConstant([sum], program.number(0));
        for (const at of used) code.write([sum], code.compute(code.temporary(int32), "Add", [sum], [parts[at]]));
        code.leave(out, code.copy(code.temporary(int32), [sum]));
        program.entry(name, code.done(name, out));
    }
    const { api, text } = await run(program), value = { a: 1, b: 20, c: 300 };
    assert.deepEqual([api.one(value), api.two(value), api.none(value)], [20, 301, 0]);
    assert.equal(text.match(/\.b\b/g).length, 1);
});

test("a list gives names, a count and a rest as in the evaluation", async () => {
    for (const count of [0, 1, 2, 3, 5]) for (const [width, named] of [[2, [0, 1]], [3, [0, 2]], [1, []], [0, []]]) {
        const all = owned(count), { program, int32, uint32, list, maybe } = all;
        const result = program.array(int32, 6), code = program.code(), out = code.output(result);
        const length = code.temporary(uint32), tail = code.temporary(list), slots = named.map(position => [position, code.temporary(maybe)]);
        code.unpackList(code.items(code.temporary(list), all.numbers), { width, named: slots, count: length, tail });
        const parts = slots.map(([, slot]) => known(code, all, slot));
        while (parts.length < 2) { const zero = code.local(int32); code.writeConstant([zero], program.number(0)); parts.push(zero); }
        parts.push(code.convert(code.temporary(int32), "uint32", "int32", [length]));
        // The first three elements of the rest, each as 100 if there is none.
        for (let at = 0; at < 3; at += 1) {
            const name = code.local(int32), there = code.compare(code.temporary(program.truth), "less", { constant: program.number(at + width, "uint32") }, [length], "uint32");
            const index = code.local(uint32);
            code.writeConstant([index], program.number(at, "uint32"));
            code.choose([there], () => code.write([name], code.copy(code.temporary(int32), [tail, element(index, int32)])), () => code.writeConstant([name], program.number(100)));
            parts.push(name);
        }
        code.leave(out, code.items(code.temporary(result), parts.map(slot => code.copy(code.temporary(int32), [slot]))));
        const body = code.done("parts", out);
        program.entry("parts", body);
        const expected = evaluate(program, body);
        assert.equal(expected.outcome, "produced");
        const at = position => position < count ? position + 1 : 100;
        const names = [...named.map(at), 0, 0].slice(0, 2);
        assert.deepEqual(expected.value, [...names, count, at(width), at(width + 1), at(width + 2)]);
        const { api, text } = await run(program);
        assert.deepEqual([...api.parts()], expected.value, text);
    }
});

test("elements without a name and gaps in the runtime", () => {
    const next = random(7), pick = below => next.next().value % below;
    for (let round = 0; round < 500; round += 1) {
        const list = Array.from({ length: pick(9) }, (_, at) => at), width = pick(7);
        const named = Array.from({ length: width }, (_, at) => at).filter(() => pick(2) === 0), rest = Array.from({ length: width }, (_, at) => at).filter(at => !named.includes(at));
        assert.deepEqual(arrays.gaps(list, rest), list.filter(at => rest.includes(at)));
        const left = list.filter(at => !named.includes(at));
        assert.equal(arrays.leaveOut(list, named), list);
        assert.deepEqual(list, left);
        const data = bytes.makeBytes(Uint8Array.from({ length: pick(9) }, (_, at) => at)), before = [...data.data];
        bytes.dropBytes(data, width);
        assert.deepEqual([...data.data.subarray(0, data.count)], before.slice(width));
    }
});
