import type { uint32 } from "./core.js";

export type InputList<Value> = readonly Value[];

export function inputCount<Value>(values: InputList<Value>): uint32 { return values.length; }
export function inputAt<Value>(values: InputList<Value>, index: uint32): Value | null { return values[index] ?? null; }
