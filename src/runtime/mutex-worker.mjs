import { threadId } from "node:worker_threads";
import { reentry } from "./fault.mjs";

// A mutex that several threads can have. One word holds the thread that owns the lock, or
// zero. The main thread has the id 0, so the word has one more than the id. The value is stored behind it while the lock is free. Taking the lock moves the value out to the guard. Every way out stores it again before the lock is free.
const header = 4;

// `store(view, offset, value)` and `load(view, offset)` are generated for the type of the value.
export function createMutexAcross(size, store, value) {
    const memory = new SharedArrayBuffer(header + size);
    const data = new DataView(memory, header);
    store(data, 0, value);
    return { owner: new Int32Array(memory, 0, 1), data };
}

function free(mutex) {
    Atomics.store(mutex.owner, 0, 0);
    Atomics.notify(mutex.owner, 0, 1);
}

export function lockAcross(mutex, load, operation, site, start, end) {
    const own = threadId + 1;
    while (true) {
        const prior = Atomics.compareExchange(mutex.owner, 0, 0, own);
        if (prior === 0) break;
        if (prior === own) reentry(operation, site, start, end);
        Atomics.wait(mutex.owner, 0, prior);
    }
    try {
        return { mutex, value: load(mutex.data, 0) };
    } catch (error) {
        free(mutex);
        throw error;
    }
}

export function unlockAcross(guard, store) {
    store(guard.mutex.data, 0, guard.value);
    free(guard.mutex);
}
