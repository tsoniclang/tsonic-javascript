import type { mut, uint32 } from "./core.js";

export type Names = Map<string, uint32>;

export function createNames(): Names { return new Map<string, uint32>(); }
export function nameCount(names: Names): uint32 { return names.size; }
export function findName(names: Names, key: string): uint32 | null { return names.get(key) ?? null; }
export function internName(names: mut<Names>, key: string): uint32 | null {
    const prior = findName(names, key);
    if (prior !== null) return prior;
    const next = names.size;
    if (next === 0xffff_ffff) return null;
    try {
        names.set(key, next);
    } catch (error) {
        if (error instanceof RangeError) return null;
        throw error;
    }
    return next;
}
