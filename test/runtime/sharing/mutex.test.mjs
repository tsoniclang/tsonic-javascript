import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, exercise } from "../../support/project.mjs";
import { traced } from "../../support/trace.mjs";

import { examples } from "../../support/run-text.mjs";

const cases = await examples("concurrency/guards/owners-and-guards");
const { source: program } = cases["mutex-single-thread-owners"];

for (const worker of [false, true]) test("a mutex of one thread has any value, and several owners change it" + (worker ? ", also in a worker" : ""), () => {
    const output = compile({ "main.ts": program }, { names: ["owners", "called", "twice", "thrown", "listeners"], worker });
    // Nothing outside can have one of them, so there is no shared memory.
    assert.deepEqual(output.runtime.filter(name => /worker|atomic/.test(name)), []);
    exercise(output, `
        assert.deepEqual([api.owners(), api.called(), api.twice(), api.thrown(), api.listeners()], ["a+b+a 2 3", 60, "held 5", 1, "abb"]);
    `);
});

for (const worker of [false, true]) test("a mutex releases its value with its last owner" + (worker ? ", also from shared memory" : ""), () => {
    traced(`
        class File {
            number: int32;
            constructor(number: int32) { this.number = number; }
            @drop close(this: mut<File>): void { note(this.number); }
        }
        export function open(number: int32): Mutex<File> { return new Mutex<File>(new File(number)); }
        export function change(file: Mutex<File>, number: int32): void { using guard = file.lock(); guard.value = new File(number); }
        export function close(file: owned<Mutex<File>>): void {}
        export function local(): void { const files = new Shared<Mutex<File[]>>(new Mutex<File[]>([new File(7)])); const other = copy(files); }
    `, ["open", "change", "close", "local"], `
        const file = api.open(1);
        events();
        api.change(file, 2);
        events(1);
        api.close(file);
        events(2);
        api.local();
        events(7);
    `, { worker });
});
