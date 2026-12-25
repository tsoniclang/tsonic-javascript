import { markAsUncloneable } from "node:worker_threads";

// Owners in several threads. Each thread has its own copy of the handle; the count is shared memory.
export function shareAcross(value) {
    const owners = new BigUint64Array(new SharedArrayBuffer(8));
    Atomics.store(owners, 0, 1n);
    return { value, owners };
}

// A value that cannot be in two threads keeps its handle in this one.
export function keepLocal(handle) {
    markAsUncloneable(handle);
    return handle;
}

export function retainAcross(handle) {
    Atomics.add(handle.owners, 0, 1n);
    return handle;
}

// Only the exchange creates an owner. A count of zero is final, so it is never added to.
export function upgradeAcross(handle) {
    let count = Atomics.load(handle.owners, 0);
    while (count !== 0n) {
        const prior = Atomics.compareExchange(handle.owners, 0, count, count + 1n);
        if (prior === count) return handle;
        count = prior;
    }
    return null;
}

export function leaveAcross(handle) { return Atomics.sub(handle.owners, 0, 1n) === 1n; }
