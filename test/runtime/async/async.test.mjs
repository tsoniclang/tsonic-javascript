import assert from "node:assert/strict";
import { test } from "node:test";
import { itemsOf, sequenceFrom, sequenceTo } from "../../../dist/runtime/iterable.mjs";
import { awaitPromise } from "../../../dist/runtime/promise.mjs";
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

test("native items have one owner before and after conversion, until delivery or close", async () => {
    for (const when of ["before arrival", "after conversion", "after delivery", "end"]) {
        const events = [];
        const native = {
            [Symbol.asyncIterator]() { return this; },
            next() { return Promise.resolve({ done: when === "end", value: 7 }); },
            return() { events.push("returned"); return { done: true }; },
        };
        const sequence = sequenceFrom(native, value => {
            events.push("converted");
            return value + 1;
        }, value => events.push(value));
        const answer = next(sequence);
        if (when === "after conversion") {
            await Promise.resolve();
            assert.deepEqual(events, ["converted"]);
        }
        if (when === "after delivery") assert.deepEqual(await answer, item(8));
        sequence.close();
        sequence.close();
        if (when !== "after delivery") assert.deepEqual(await answer, end);
        if (when === "after conversion") assert.deepEqual(events, ["converted", 8, "returned"]);
        else if (when === "after delivery") assert.deepEqual(events, ["converted", "returned"]);
        else if (when === "before arrival") assert.deepEqual(events, ["returned", "converted", 8]);
        else assert.deepEqual(events, ["returned"]);
    }
});

test("a native iterator is returned once even if its return fails before the first request", async () => {
    for (const immediate of [false, true]) {
        let closed = 0;
        const sequence = sequenceFrom({
            [Symbol.asyncIterator]() { return this; },
            next: assert.fail,
            return() {
                closed++;
                if (immediate) throw new Error("immediate");
                return Promise.reject(new Error("later"));
            },
        }, null, null);
        sequence.close();
        sequence.close();
        assert.deepEqual(await next(sequence), end);
        assert.equal(closed, 1);
    }
});

test("returning from converted iterators closes their sources and never converts an end marker", async () => {
    const events = [];
    function* values() {
        try { yield 2; }
        finally { events.push("closed"); }
    }
    const double = value => 2 * value;
    const plain = itemsOf(values(), double);
    assert.equal(plain[Symbol.iterator](), plain);
    assert.deepEqual(plain.next(), { done: false, value: 4 });
    assert.deepEqual(plain.return(9), { done: true, value: 9 });
    assert.deepEqual(plain.next(), { done: true, value: undefined });
    const sequence = startSequence((function* () {
        try { yield new Item(3); }
        finally { events.push("async closed"); }
    })(), null);
    const raw = sequence[Symbol.asyncIterator]();
    assert.equal(raw[Symbol.asyncIterator](), raw);
    const converted = sequenceTo(sequence, double);
    assert.equal(converted[Symbol.asyncIterator](), converted);
    assert.deepEqual(await converted.next(), { done: false, value: 6 });
    assert.deepEqual(await converted.return(7), { done: true, value: 7 });
    assert.deepEqual(await raw.next(), { done: true, value: undefined });
    assert.deepEqual(events, ["closed", "async closed"]);
});

test("close in a running sequence finishes the body even if releasing the item fails", async () => {
    const events = [];
    const sequence = startSequence((function* () {
        try {
            sequence.close();
            yield new Item(4);
        } finally { events.push("body"); }
    })(), value => { events.push(value); throw new Error("release"); });
    assert.deepEqual(await next(sequence), { ok: false, value: "release" });
    assert.deepEqual(await next(sequence), end);
    sequence.close();
    assert.deepEqual(events, [4, "body"]);
});

test("close in a running sequence closes the child it is about to wait for", async () => {
    const events = [];
    const child = awaitPromise(Promise.resolve(7), null, value => events.push(value));
    const sequence = startSequence((function* () {
        try {
            sequence.close();
            yield child;
            assert.fail("the closed sequence resumed");
        } finally { events.push("body"); }
    })(), null);
    assert.deepEqual(await next(sequence), end);
    assert.throws(() => child.take(assert.fail), /TaskConsumed/);
    assert.deepEqual(events, ["body", 7]);
});

test("closing a promise after take cancels a queued delivery and releases once", async () => {
    const released = [];
    const task = awaitPromise(Promise.resolve(8), null, value => released.push(value));
    await Promise.resolve();
    task.take(assert.fail);
    task.close();
    task.close();
    await Promise.resolve();
    assert.deepEqual(released, [8]);
});
