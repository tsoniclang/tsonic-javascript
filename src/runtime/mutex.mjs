import { reentry } from "./fault.mjs";

// A mutex that stays in one thread. Its guard is the same object, so the value is changed where it is.
export function createMutex(value) { return { value, held: false }; }

// Whoever finds it held is inside the block of the holder, so nobody waits.
export function lock(mutex, operation, site, start, end) {
    if (mutex.held) reentry(operation, site, start, end);
    mutex.held = true;
    return mutex;
}

export function unlock(guard) { guard.held = false; }
