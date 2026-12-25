// `Kind` is the typed array of the value. A boolean uses one byte.
export function createAtomic(Kind, initial) {
    const cell = new Kind(new SharedArrayBuffer(Kind.BYTES_PER_ELEMENT));
    Atomics.store(cell, 0, initial);
    return cell;
}
