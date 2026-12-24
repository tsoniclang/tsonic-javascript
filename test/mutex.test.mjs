import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, exercise } from "./support/project.mjs";
import { traced } from "./support/trace.mjs";

const program = `
    class State {
        names: string[];
        ages: Map<string, int32>;
        calls: Shared<(value: int32) => int32>[];
        constructor() { this.names = []; this.ages = new Map<string, int32>(); this.calls = []; }
    }
    function put(state: Shared<Mutex<State>>, name: string, age: int32): void {
        using guard = state.value.lock();
        guard.value.names.add(name);
        guard.value.ages.set(name, age);
    }
    export function owners(): string {
        const first = new Shared<Mutex<State>>(new Mutex<State>(new State()));
        const second = copy(first);
        put(first, "a", 1);
        put(second, "b", 2);
        put(first, "a", 3);
        using guard = second.value.lock();
        return \`\${guard.value.names.join("+")} \${guard.value.ages.count} \${guard.value.ages.get("a") ?? 0}\`;
    }
    export function called(): int32 {
        const state = new Shared<Mutex<State>>(new Mutex<State>(new State()));
        for (const by of [1, 2, 3]) {
            using guard = state.value.lock();
            guard.value.calls.add(new Shared<(value: int32) => int32>(move(value => value * by)));
        }
        using guard = state.value.lock();
        let sum: int32 = 0;
        for (const call of guard.value.calls) sum += call.value(10);
        return sum;
    }
    function both(first: Mutex<int32>, second: Mutex<int32>): int32 {
        using a = first.lock();
        using b = second.lock();
        return a.value + b.value;
    }
    export function twice(): string {
        const number = new Mutex<int32>(4);
        let result = "";
        try { both(number, number); } catch (error) { result = "held"; }
        using guard = number.lock();
        guard.value += 1;
        return \`\${result} \${guard.value}\`;
    }
    export function thrown(): uint32 {
        const list = new Mutex<string[]>([]);
        try {
            using guard = list.lock();
            guard.value.add("kept");
            throw new Error("stop");
        } catch (error) {}
        using guard = list.lock();
        return guard.value.count;
    }
    class Listeners {
        rows: Map<int32, Shared<() => void>>;
        next: int32;
        constructor() { this.rows = new Map<int32, Shared<() => void>>(); this.next = 0; }
    }
    function emit(all: Shared<Mutex<Listeners>>): void {
        let now: Shared<() => void>[] = [];
        {
            using guard = all.value.lock();
            for (const row of guard.value.rows) now.add(copy(row.value));
        }
        for (const listener of now) listener.value();
    }
    function listen(all: Shared<Mutex<Listeners>>, seen: Shared<Mutex<string[]>>, name: string, once: boolean): void {
        const id = next(all);
        const own = all.weak();
        const log = copy(seen);
        const run = move(() => {
            { using guard = log.value.lock(); guard.value.add(name); }
            const live = own.upgrade();
            if (live !== null && once) { using guard = live.value.lock(); guard.value.rows.remove(id); }
        });
        using guard = all.value.lock();
        guard.value.rows.set(id, new Shared<() => void>(move(run)));
    }
    function next(all: Shared<Mutex<Listeners>>): int32 {
        using guard = all.value.lock();
        guard.value.next += 1;
        return guard.value.next;
    }
    export function listeners(): string {
        const all = new Shared<Mutex<Listeners>>(new Mutex<Listeners>(new Listeners()));
        const seen = new Shared<Mutex<string[]>>(new Mutex<string[]>([]));
        listen(all, seen, "a", true);
        listen(all, seen, "b", false);
        emit(all);
        emit(all);
        using guard = seen.value.lock();
        return guard.value.join("");
    }
`;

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
