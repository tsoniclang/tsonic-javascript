import { missing } from "./fault.mjs";

// A map goes from a key to an entry { key, value }, so that the value has a place that can be lent and changed.
export function entry(map, key, operation, site, start, end) {
    const found = map.get(key);
    if (found === undefined) missing(operation, site, start, end);
    return found;
}

// Adds a value, or replaces one and keeps its place in the order. Gives the old value, or null.
export function put(map, key, value) {
    const found = map.get(key);
    if (found === undefined) {
        map.set(key, { key, value });
        return null;
    }
    const old = found.value;
    found.value = value;
    return old;
}

export function take(map, key) {
    const found = map.get(key);
    if (found === undefined) return null;
    map.delete(key);
    return found.value;
}
