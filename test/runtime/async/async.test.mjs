import assert from "node:assert/strict";
import { test } from "node:test";
import { Item, startSequence } from "../../../dist/runtime/sequence.mjs";
import { examples, native } from "../../support/run-text.mjs";

const cases = await examples("concurrency/sequences/results");

const received = task => new Promise(receive => task.take(receive));
const item = value => ({ ok: true, value: { done: false, value } }), end = { ok: true, value: { done: true, value: null } };
const next = async sequence => { const { ok, value } = await received(sequence.next()); return { ok, value: ok ? { done: value.done, value: value.value } : value.message }; };

test("only the first receiver gets the item of an open request", async () => {
    const sequence = startSequence((function* () { yield new Item(7); })(), null);
    const request = sequence.next(), first = received(request);
    assert.throws(() => request.take(assert.fail), /TaskConsumed/);
    const answer = await first;
    assert.equal(answer.ok, true);
    assert.deepEqual(answer.value, new Item(7));
    assert.throws(() => request.take(assert.fail), /TaskConsumed/);
    assert.deepEqual(await next(sequence), end);
});

test("a sequence releases the pending item once if its cleanup tries to suspend", () => {
    const events = [];
    const sequence = startSequence((function* () {
        try { yield new Item(1); }
        finally { events.push("cleanup"); yield new Item(2); }
    })(), value => events.push(value));
    sequence.next();
    assert.throws(() => sequence.close(), /SuspendingClose/);
    sequence.close();
    assert.deepEqual(events, [1, "cleanup"]);
});

test("a sequence gives its items after what it waits for, and ends its owners once", async () => {
    const api = await native(cases["sequence-items-and-owners"], ["events", "numbers", "make", "failing"]);
    const events = (...expected) => assert.deepEqual(api.events(), expected);
    events();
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
    events();
});

test("an item that nobody took is released", async () => {
    const api = await native(cases["delivery-of-first-item"], ["events", "tokens"]);
    const events = (...expected) => assert.deepEqual(api.events(), expected);
    events();
    const sequence = api.tokens(), request = sequence.next();
    await new Promise(setImmediate);
    request.close();
    events(1);
    assert.deepEqual(await next(sequence), end);
    events();
});

test("closing a body that waits for an item closes the sequence first", async () => {
    const api = await native(cases["closing-waiting-body"], ["events", "consumer", "through"]);
    const events = (...expected) => assert.deepEqual(api.events(), expected);
    events();
    assert.deepEqual(await received(api.consumer()), { ok: true, value: 1 });
    events(2, 1, 4, 3);
    api.consumer().close();
    events(2, 1, 4, 3);
    assert.deepEqual(await received(api.through()), { ok: true, value: 2 });
    events(2, 1, 5);
    api.through().close();
    events(2, 1);
    events();
});

test("an input that an async arrow leaves out ends once with the task, also after an error or if the task is closed", async () => {
    const api = await native(cases["abandoned-inputs"], ["events", "short", "long"]);
    const events = (...expected) => assert.deepEqual(api.events(), expected);
    events();
    for (const call of [api.short, api.long]) {
        assert.deepEqual(await received(call(false)), { ok: true, value: 4 });
        events(3, 5, 4);
        const { ok, value } = await received(call(true));
        assert.deepEqual([ok, value.message], [false, "own"]);
        events(2, 3, 5, 4);
        call(false).close();
        events(3, 5, 4);
    }
    events();
});
