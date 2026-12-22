// Owners on one thread. The number of owners is limited by memory, far below the integers that a number holds exactly.
export function share(value) { return { value, owners: 1 }; }

export function retain(handle) {
    handle.owners += 1;
    return handle;
}

// A handle without an owner stays that way.
export function upgrade(handle) {
    if (handle.owners === 0) return null;
    handle.owners += 1;
    return handle;
}

// Gives one owner away. The caller releases the value if this was the last one.
export function leave(handle) {
    handle.owners -= 1;
    return handle.owners === 0;
}
