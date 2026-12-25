import assert from "node:assert/strict";
import { test } from "node:test";
import { field, Program, shared, target } from "../../program/build.mjs";
import { random, run } from "../../program/run.mjs";

test("a record type is an object with its own field names, and a copy is another object", async () => {
    const program = new Program(), { int32, text } = program;
    const cat = program.shape({ name: text, age: int32 });
    const code = program.code(), value = code.input(cat, "change"), out = code.output(cat);
    code.leave(out, code.copy(code.temporary(cat), [value, target(cat)]));
    program.entry("copied", code.done("copied", out, cat));
    const other = program.code(), changed = other.input(cat, "change");
    other.writeConstant([changed, target(cat), field(0, int32)], program.number(9));
    other.end();
    program.entry("change", other.done("change"));
    const { api } = await run(program);
    const object = { age: 3, name: "a" }, copy = api.copied(object);
    api.change(object);
    assert.deepEqual([object, copy], [{ age: 9, name: "a" }, { age: 3, name: "a" }]);
});

test("a record type and a class have a shared field", async () => {
    const program = new Program(), { int32, text } = program;
    const cat = program.shape({ name: text, age: int32 }), dog = program.record("Dog", { name: text, age: int32 });
    const either = program.union(cat, dog), age = shared("age", int32, [[cat, 0], [dog, 1]]);
    const code = program.code(), value = code.input(either, "read"), out = code.output(int32);
    code.leave(out, code.copy(code.temporary(int32), [value, target(either), age]));
    program.entry("age", code.done("age", out, int32));
    const { api, text: written } = await run(program);
    assert.match(written, /\.value\.age;/);
    const numbers = random(7);
    for (let count = 0; count < 4; count += 1) {
        const age = numbers.next().value % 100, name = "n";
        assert.equal(api.age({ tag: count, value: count % 2 === 0 ? { age, name } : { name, age } }), age);
    }
});
