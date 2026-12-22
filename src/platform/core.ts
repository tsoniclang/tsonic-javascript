export type uint32 = number;
export type int32 = number;
export type mut<Value, _Source = never> = Value;
export type borrow<Value, _Source = never> = Value;
export type owned<Value> = Value;
export const Error = globalThis.Error;
export function move<Value>(value: owned<Value>): Value { return value; }
export interface ImplicitlyCopyable {}
export type origins<Value, _Source> = Value;
