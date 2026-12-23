import { test } from "node:test";
import { traced } from "./support/trace.mjs";

// Async methods, arrows and generators, and `for await`. The rules are in part 15, sections 3 and 4, of the low-level
// design of the compiler.
const common = `
    class Token {
        id: int32;
        constructor(n: int32) { this.id = n; }
        @drop dispose(this: mut<Token>): void { note(this.id); }
    }
    async function step(n: owned<int32>): Task<int32> { return n; }
    async function fail(n: owned<int32>): Task<int32> { note(n); throw new Error("own"); }
`;
const helpers = `
    const received = task => new Promise(receive => task.take(receive));
    const item = value => ({ ok: true, value: { done: false, value } }), end = { ok: true, value: { done: true, value: null } };
    const next = async sequence => { const { ok, value } = await received(sequence.next()); return { ok, value: ok ? { done: value.done, value: value.value } : value.message }; };
`;

test("a sequence gives its items after what it waits for, and ends its owners once", () => {
    traced(common + `
        export async function* numbers(count: owned<int32>): AsyncSequence<int32> {
            const held = new Token(100);
            for (let n: int32 = 0; n < count; n += 1) yield await step(n * held.id);
            note(7);
        }
        export async function* early(given: owned<Token>): AsyncSequence<int32> { yield given.id; }
        export function make(): AsyncSequence<int32> { return early(new Token(5)); }
        export async function* failing(): AsyncSequence<int32> { const held = new Token(3); yield 1; yield await fail(2); }
    `, ["numbers", "make", "failing"], helpers + `
        const all = api.numbers(2);
        for (const wanted of [item(0), item(100), end, end]) assert.deepEqual(await next(all), wanted);
        events(7, 100);
        for (const taken of [0, 1]) {
            const sequence = api.numbers(9);
            for (let index = 0; index < taken; index += 1) await next(sequence);
            sequence.close();
            sequence.close();
            assert.deepEqual(await next(sequence), end);
            events(...taken === 0 ? [] : [100]);
        }
        const waiting = api.numbers(9), open = next(waiting);
        waiting.close();
        assert.deepEqual(await open, end);
        events(100);
        api.make().close();
        events(5);
        const failing = api.failing();
        assert.deepEqual([await next(failing), await next(failing), await next(failing)], [item(1), { ok: false, value: "own" }, end]);
        events(2, 3);
    `);
});

test("an item that nobody took is released", () => {
    traced(common + `
        export async function* tokens(): AsyncSequence<Token> { yield new Token(await step(1)); yield new Token(2); }
    `, ["tokens"], helpers + `
        const sequence = api.tokens(), request = sequence.next();
        await new Promise(setImmediate);
        request.close();
        events(1);
        assert.deepEqual(await next(sequence), end);
    `);
});

test("a loop that waits ends the sequence on every way out", () => {
    traced(common + `
        async function* tokens(count: owned<int32>): AsyncSequence<Token> {
            const held = new Token(90);
            for (let n: int32 = 1; n <= count; n += 1) yield new Token(await step(n));
        }
        export async function whole(): Task<int32> { let sum: int32 = 0; for await (const t of tokens(3)) { sum += t.id; } return sum; }
        export async function left(): Task<int32> { for await (const t of tokens(3)) { if (t.id === 2) break; } return 4; }
        export async function given(): Task<int32> { for await (const t of tokens(3)) { return t.id; } return 0; }
        export async function thrown(): Task<int32> {
            try { for await (const t of tokens(3)) { throw new Error("own"); } } catch { return 6; } finally { note(8); }
            return 0;
        }
        export async function inside(): Task<int32> {
            let sum: int32 = 0;
            for await (const a of tokens(2)) for await (const b of tokens(1)) sum += a.id * 10 + b.id;
            return sum;
        }
    `, ["whole", "left", "given", "thrown", "inside"], helpers + `
        for (const [name, value, ...ended] of [["whole", 6, 1, 2, 3, 90], ["left", 4, 1, 2, 90], ["given", 1, 1, 90], ["thrown", 6, 1, 90, 8], ["inside", 32, 1, 90, 1, 1, 90, 2, 90]]) {
            assert.deepEqual(await received(api[name]()), { ok: true, value }, name);
            events(...ended);
        }
    `);
});

test("closing a body that waits for an item closes the sequence first", () => {
    traced(common + `
        async function* tokens(): AsyncSequence<int32> { const held = new Token(1); try { yield await step(1); } finally { note(2); } }
        export async function consumer(): Task<int32> {
            const own = new Token(3);
            let sum: int32 = 0;
            try { for await (const n of tokens()) { sum += n; } } catch { note(66); } finally { note(4); }
            return sum;
        }
        async function* passing(): AsyncSequence<int32> { for await (const n of tokens()) { yield n + 1; } note(5); }
        export async function through(): Task<int32> { let sum: int32 = 0; for await (const n of passing()) { sum += n; } return sum; }
    `, ["consumer", "through"], helpers + `
        assert.deepEqual(await received(api.consumer()), { ok: true, value: 1 });
        events(2, 1, 4, 3);
        api.consumer().close();
        events(2, 1, 4, 3);
        assert.deepEqual(await received(api.through()), { ok: true, value: 2 });
        events(2, 1, 5);
        api.through().close();
        events(2, 1);
    `);
});

test("a method and an arrow give a task as a function does", () => {
    traced(common + `
        class Account {
            total: int32;
            constructor(n: int32) { this.total = n; }
            async sum(this: owned<Account>, more: owned<int32>): Task<int32> { return this.total + await step(more); }
            static async twice(n: owned<int32>): Task<int32> { return await step(n) * 2; }
        }
        export async function methods(): Task<int32> { return await new Account(3).sum(4) + await Account.twice(5); }
        export async function arrows(): Task<int32> {
            const held = new Token(6);
            const add = async (n: owned<int32>): Task<int32> => { const own = new Token(n); return await step(n) + own.id; };
            return await add(2) + held.id;
        }
    `, ["methods", "arrows"], helpers + `
        assert.deepEqual(await received(api.methods()), { ok: true, value: 17 });
        assert.deepEqual(await received(api.arrows()), { ok: true, value: 10 });
        events(2, 6);
    `);
});

test("100,000 items that are ready need no more stack than one, also through a second sequence", () => {
    traced(common + `
        async function* count(end: owned<int32>): AsyncSequence<int32> { for (let n: int32 = 0; n < end; n += 1) yield n; }
        async function* through(end: owned<int32>): AsyncSequence<int32> { for await (const n of count(end)) { yield n; } }
        export async function sum(): Task<int32> { let all: int32 = 0; for await (const n of through(100000)) { all = (all + n) % 1000003; } return all; }
    `, ["sum"], helpers + "assert.deepEqual(await received(api.sum()), { ok: true, value: 4999950000 % 1000003 });\n");
});

test("an input that an async arrow leaves out ends once with the task, also after an error or if the task is closed", () => {
    traced(common + `
        async function use(call: (n: owned<int32>, first: owned<Token>, second: owned<Token>) => Task<int32>): Task<int32> { return await call(1, new Token(4), new Token(5)); }
        export async function short(fails: owned<boolean>): Task<int32> { return await use(async n => { const own = new Token(3); if (fails) await fail(2); return await step(n) + own.id; }); }
        export async function long(fails: owned<boolean>): Task<int32> { return await use(async (n, first, second) => { const own = new Token(3); if (fails) await fail(2); return await step(n) + own.id; }); }
    `, ["short", "long"], helpers + `
        for (const call of [api.short, api.long]) {
            assert.deepEqual(await received(call(false)), { ok: true, value: 4 });
            events(3, 5, 4);
            const { ok, value } = await received(call(true));
            assert.deepEqual([ok, value.message], [false, "own"]);
            events(2, 3, 5, 4);
            call(false).close();
            events(3, 5, 4);
        }
    `);
});
