export type uint32 = number;
export type int32 = number;
export type mut<Value> = Value;
export type borrow<Value> = Value;
export type owned<Value> = Value;
export const Error = globalThis.Error;
export function move<Value>(value: owned<Value>): Value { return value; }
