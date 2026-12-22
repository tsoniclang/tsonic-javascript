import type { mut, owned, uint32 } from "./core.js";

export type List<Value> = Value[];

export function item<Value>(rows: readonly Value[], index: uint32): Value {
    const value = rows[index];
    if (value === undefined) throw new Error("Missing target row");
    return value;
}

export function createList<Value>(): List<Value> { return []; }
export function rowCount<Value>(rows: List<Value>): uint32 { return rows.length; }
export function appendRow<Value>(rows: mut<List<Value>>, value: owned<Value>): void { rows.push(value); }
export function editRow<Value>(rows: mut<List<Value>>, position: uint32): mut<Value> { return item(rows, position); }
export function popRow<Value>(rows: mut<List<Value>>): Value {
    const row = rows.pop();
    if (row === undefined) throw new Error("Missing target row");
    return row;
}

export function replaceRow<Value>(rows: mut<List<Value>>, index: uint32, value: owned<Value>): void {
    if (index >= rows.length) throw new Error("Invalid target position");
    rows[index] = value;
}
