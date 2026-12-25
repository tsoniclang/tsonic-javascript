import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { createAtomic } from "../../dist/runtime/atomic.mjs";
import * as fault from "../../dist/runtime/fault.mjs";
import { spreadMap } from "../../dist/runtime/map.mjs";
import { createMutex, lock, unlock } from "../../dist/runtime/mutex.mjs";
import { createMutexAcross, lockAcross, unlockAcross } from "../../dist/runtime/mutex-worker.mjs";
import { unwind } from "../../dist/runtime/release.mjs";
import { round32 } from "../../dist/runtime/round.mjs";
import { leaveAcross, keepLocal, shareAcross, upgradeAcross } from "../../dist/runtime/shared-worker.mjs";
import { leave, retain, share, upgrade } from "../../dist/runtime/shared.mjs";
import { startTask } from "../../dist/runtime/task.mjs";
import { random } from "../output/generate.mjs";
import { failureTexts } from "../support/failure-texts.mjs";

const folder = new URL("../../dist/runtime/", import.meta.url);
const store = (view, offset, value) => view.setFloat64(offset, value, true);
const take = task => new Promise(receive => task.take(receive));
const turn = () => new Promise(setImmediate);

async function threads(...jobs) {
    return Promise.all(jobs.map(async workerData => {
        const worker = new Worker(new URL("./thread.mjs", import.meta.url), { workerData });
        // Both are awaited from the start: the thread can end right after its answer.
        const [[answer]] = await Promise.all([once(worker, "message"), once(worker, "exit")]);
        return answer;
    }));
}

test("the catalog lists every function and every import of the files", async () => {
    const catalog = await readFile(new URL("../../src/runtime/catalog.ts", import.meta.url), "utf8");
    const files = new Map(Array.from(catalog.matchAll(/const (\w+) = new RuntimeFile\("([^"]+)", (?:(\w+)\.name|null), (?:(\w+)\.name|null)\)/g),
        ([, constant, name, ...needs]) => [constant, { name, needs: needs.filter(Boolean), functions: [] }]));
    for (const [, constant, name] of catalog.matchAll(/new RuntimeFunction\((\w+), "(\w+)"\)/g)) files.get(constant).functions.push(name);
    assert.deepEqual([...files.values()].map(file => file.name).sort(), (await readdir(folder)).filter(name => name.endsWith(".mjs")).sort());
    for (const { name, needs, functions } of files.values()) {
        const text = await readFile(new URL(name, folder), "utf8");
        const imports = Array.from(text.matchAll(/from "\.\/([^"]+)"/g), match => match[1]);
        // A file can also import what the one that it needs imports itself.
        const near = needs.map(row => files.get(row)), known = near.concat(near.flatMap(file => file.needs.map(row => files.get(row))));
        assert.ok(near.every(file => imports.includes(file.name)) && imports.every(row => known.some(file => file.name === row)), name);
        const internal = { "fault.mjs": ["group", "missing", "order", "reentry", "separator"], "reader.mjs": ["readMistake", "readPattern"] }[name] ?? [];
        assert.deepEqual([...functions, ...internal].sort(), Object.keys(await import(new URL(name, folder))).sort(), name);
    }
});

test("a fault carries its category, operation and place, and the text of the language", async () => {
    const site = { packageInstance: "project", source: "main.ts" };
    const texts = {};
    for (const [name, fail] of Object.entries(fault)) {
        if (name === "uncopied") continue;
        assert.throws(() => fail("Operation", site, 4, 9), error => {
            assert.equal(error.constructor, Error, name);
            assert.deepEqual({ ...error }, { category: error.category, operation: "Operation", packageInstance: "project", source: "main.ts", start: 4, end: 9 });
            texts[error.category] = error.message;
            return true;
        });
    }
    assert.deepEqual(texts, await failureTexts());
});

test("pending work is released from the top, also after an error, and the last error arrives", () => {
    const seen = [], step = ({ id, inside = [], bad = false }, work) => {
        seen.push(id);
        for (const one of inside) work.push(step, one);
        if (bad) throw new Error("" + id);
    };
    const value = { id: 1, inside: [{ id: 5, bad: true }, { id: 2, bad: true, inside: [{ id: 4 }, { id: 3 }] }] };
    assert.throws(() => unwind(step, value), { message: "5" });
    assert.deepEqual(seen.splice(0), [1, 2, 3, 4, 5]);
    const map = new Map([[1, { value: { id: 1 } }], [2, { value: { id: 2 } }]]);
    unwind((given, work) => spreadMap(given, step, work), map);
    assert.deepEqual([map.size, seen], [0, [2, 1]]);
});

test("a 64-bit integer is rounded once to float32, ties to even", () => {
    // The nearest of the two neighbours in float32, compared exactly as integers.
    const nearest = value => {
        const view = new DataView(new ArrayBuffer(4));
        view.setFloat32(0, Math.fround(Number(value)));
        const middle = view.getInt32(0);
        let best = null;
        for (const pattern of [middle - 1, middle, middle + 1]) {
            view.setInt32(0, pattern);
            const candidate = view.getFloat32(0);
            if (!Number.isInteger(candidate)) continue;
            const difference = BigInt(candidate) - value;
            const distance = difference < 0n ? -difference : difference;
            if (best === null || distance < best.distance || (distance === best.distance && pattern % 2 === 0)) best = { candidate, distance };
        }
        return best.candidate;
    };
    const values = [0n, 1n, -1n, 16777215n, 16777216n, 16777217n, 16777219n, -16777217n, 2n ** 63n - 1n, -(2n ** 63n), 2n ** 64n - 1n,
        // Rounding to 53 bits first gives the wrong neighbour here.
        2n ** 60n + 2n ** 36n + 1n, 2n ** 60n + 2n ** 36n, 2n ** 60n + 3n * 2n ** 36n - 1n];
    const r = random(3);
    for (let index = 0; index < 20000; index += 1) values.push(BigInt.asIntN(64, BigInt(r.next()) << 32n | BigInt(r.next())) >> BigInt(r.below(40)));
    for (const value of values) assert.equal(round32(value), value === 0n ? 0 : nearest(value), String(value));
    assert.notEqual(round32(2n ** 60n + 2n ** 36n + 1n), Math.fround(Number(2n ** 60n + 2n ** 36n + 1n)));
});

test("a task runs at once and delivers one outcome in a microtask", async () => {
    const log = [];
    const child = startTask((function* () { log.push("child"); return 4; })(), null);
    const parent = startTask((function* () { log.push("parent"); return (yield child) + 1; })(), null);
    assert.deepEqual(log, ["child", "parent"]);
    let delivered = null;
    parent.take(outcome => { delivered = outcome; });
    assert.equal(delivered, null);
    assert.throws(() => parent.take(() => {}), /TaskConsumed/);
    await turn();
    assert.deepEqual(delivered, { ok: true, value: 5 });
    assert.throws(() => parent.take(() => {}), /TaskConsumed/);
    parent.close();
});

test("an error of a child is thrown at the place that waits", async () => {
    const failure = Error("child");
    const child = startTask((function* () { throw failure; })(), null);
    const parent = startTask((function* () {
        try { yield child; } catch (error) { return error === failure; }
    })(), null);
    assert.deepEqual(await take(parent), { ok: true, value: true });
    const uncaught = startTask((function* () { yield startTask((function* () { throw failure; })(), null); })(), null);
    assert.deepEqual(await take(uncaught), { ok: false, value: failure });
});

test("a task waits for a foreign task by its two methods", async () => {
    let receive = null, closed = 0;
    const foreign = { take(consumer) { receive = consumer; }, close() { closed += 1; } };
    const parent = startTask((function* () { return yield foreign; })(), null);
    const outcome = take(parent);
    receive({ ok: true, value: 7 });
    assert.deepEqual(await outcome, { ok: true, value: 7 });
    startTask((function* () { yield foreign; })(), null).close();
    assert.equal(closed, 1);
});

test("closing a task releases exactly what nobody received", async () => {
    const released = [];
    const release = value => released.push(value);
    const finished = () => startTask((function* () { return "result"; })(), release);
    finished().close();
    assert.deepEqual(released.splice(0), ["result"]);

    // The consumer is registered, but the delivery has not run yet.
    const early = finished();
    early.take(() => assert.fail("delivered after close"));
    early.close();
    early.close();
    await turn();
    assert.deepEqual(released.splice(0), ["result"]);

    const received = finished();
    assert.equal((await take(received)).value, "result");
    received.close();
    assert.deepEqual(released.splice(0), []);

    const failed = startTask((function* () { throw Error("no result"); })(), release);
    failed.close();
    assert.deepEqual(released.splice(0), []);
});

test("closing a waiting task closes its child first and then runs its cleanup", () => {
    const log = [];
    const waiting = { take() {}, close() { log.push("child"); } };
    const parent = startTask((function* () {
        try { yield waiting; } finally { log.push("cleanup"); }
    })(), null);
    parent.close();
    parent.close();
    assert.deepEqual(log, ["child", "cleanup"]);
    const failing = { take() {}, close() { throw Error("child failed to close"); } };
    const survivor = startTask((function* () {
        try { yield failing; } finally { log.push("cleanup after failure"); }
    })(), null);
    assert.throws(() => survivor.close(), /child failed to close/);
    assert.equal(log.at(-1), "cleanup after failure");
    const suspends = startTask((function* () { try { yield waiting; } finally { yield waiting; } })(), null);
    assert.throws(() => suspends.close(), /SuspendingClose/);
});

test("a hundred thousand awaits one after the other need no deep stack", async () => {
    const task = startTask((function* () {
        let sum = 0;
        for (let round = 0; round < 100000; round += 1) sum += yield startTask((function* () { return 1; })(), null);
        return sum;
    })(), null);
    assert.deepEqual(await take(task), { ok: true, value: 100000 });
});

test("an atomic holds its value in shared memory", () => {
    for (const [Kind, value] of [[Int32Array, -5], [Uint32Array, 4294967295], [BigInt64Array, -(2n ** 63n)], [Uint8Array, 1]]) {
        const cell = createAtomic(Kind, value);
        assert.equal(Atomics.load(cell, 0), value);
        assert.equal(cell.length, 1);
        assert.ok(cell.buffer instanceof SharedArrayBuffer);
    }
    assert.equal(Atomics.load(createAtomic(Uint8Array, true), 0), 1);
});

test("a lock excludes the other threads", async () => {
    const mutex = createMutexAcross(8, store, 0);
    const job = { job: "count", mutex, rounds: 20000 };
    await threads(job, job, job);
    assert.equal(mutex.data.getFloat64(0, true), 60000);
    assert.equal(Atomics.load(mutex.owner, 0), 0);
    unlockAcross(lockAcross(mutex, view => view.getFloat64(0, true), "Lock", null, 0, 0), store);
    assert.equal(mutex.data.getFloat64(0, true), 60000);
});

test("a second lock in one thread fails, and a failed load frees the lock", async () => {
    const [{ twice, broken, owner }] = await threads({ job: "reenter", mutex: createMutexAcross(8, store, 1) });
    assert.deepEqual(twice, { message: "The lock is already held", category: "LockReentry", operation: "Lock", packageInstance: "project",
        source: "main.ts", start: 3, end: 9 });
    assert.equal(broken.message, "Broken load");
    assert.equal(owner, 0);
});

test("a mutex of one thread gives its own value, and a second lock fails until the first one ends", () => {
    const mutex = createMutex([1]), guard = lock(mutex, "Lock", null, 0, 0);
    guard.value.push(2);
    assert.throws(() => lock(mutex, "Lock", { packageInstance: "project", source: "main.ts" }, 3, 9), { category: "LockReentry", start: 3 });
    unlock(guard);
    assert.deepEqual(lock(mutex, "Lock", null, 0, 0).value, [1, 2]);
    assert.throws(() => structuredClone(keepLocal(createMutex([1]))), { name: "DataCloneError" });
});

test("the last owner is the only one that is told so", () => {
    const handle = share("value");
    assert.equal(retain(handle), handle);
    assert.equal(upgrade(handle), handle);
    assert.deepEqual([leave(handle), leave(handle), leave(handle)], [false, false, true]);
    assert.equal(upgrade(handle), null);
    assert.equal(handle.owners, 0);
});

test("owners in several threads end exactly once", async () => {
    const handle = shareAcross(1);
    Atomics.store(handle.owners, 0, 4n);
    const job = { job: "owners", handle, rounds: 20000 };
    const answers = await threads(job, job, job);
    for (const { last, refused, final } of answers) assert.deepEqual([last, refused, final], [0, 0, false]);
    assert.equal(Atomics.load(handle.owners, 0), 1n);
    assert.equal(leaveAcross(handle), true);
    assert.equal(upgradeAcross(handle), null);
});

test("a handle that belongs to one thread cannot be posted", () => {
    const { port1, port2 } = new MessageChannel();
    assert.throws(() => port1.postMessage(keepLocal(share({}))), { name: "DataCloneError" });
    port1.close();
    port2.close();
});
