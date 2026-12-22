export type List<Value> = Value[];

export function item<Value>(rows: readonly Value[], index: number): Value {
    const value = rows[index];
    if (value === undefined) throw new Error("Missing target row");
    return value;
}
