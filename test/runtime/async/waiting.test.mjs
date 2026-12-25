import assert from "node:assert/strict";
import { test } from "node:test";
import { examples, native } from "../../support/run-text.mjs";

const cases = await examples("concurrency/waiting/wait-and-close");

const received = task => new Promise(receive => task.take(receive));

test("a sequence closes the regions around each of its suspensions", async () => {
    const api = await native(cases["sequence-regions-at-suspensions"], ["events", "leaves", "nested"]);
    const events = (...expected) => assert.deepEqual(api.events(), expected);
    events();
    function advance(sequence, values, ...ended) {
        for (const value of values) assert.deepEqual(sequence.next(), { done: false, value });
        assert.deepEqual(sequence.return(), { done: true, value: undefined });
        assert.equal(sequence.next().done, true);
        events(...ended);
    }
    advance(api.leaves(), []);
    advance(api.leaves(), [1], 11, 1);
    // The finalizer leaves the loop, so the body goes on after it.
    advance(api.leaves(), [1, 2], 11, 1, 12, 2, 99);
    advance(api.nested(), []);
    advance(api.nested(), [1], 11, 1);
    advance(api.nested(), [1, 2], 12, 2, 11, 1);
    advance(api.nested(), [1, 2, 3], 12, 2, 11, 1);
    events();
});

test("a release that fails while the body is closed passes its handlers", async () => {
    const api = await native(cases["release-failure-during-close-and-handlers"], ["events", "parent"]);
    const events = (...expected) => assert.deepEqual(api.events(), expected);
    events();
    const whole = api.parent(1);
    whole.close();
    events(2, 1);
    const broken = api.parent(0);
    assert.throws(() => broken.close(), { category: "ZeroDivisor" });
    events(2, 1);
    assert.deepEqual(await received(api.parent(1)), { ok: true, value: 6 });
    events(2, 1);
    assert.deepEqual(await received(api.parent(0)), { ok: true, value: 7 });
    events(2, 3, 4, 1);
    events();
});
