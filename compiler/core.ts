// The seed's representation of the primitives used by this entry.
// The portable project resolves tsonic/core to the language declarations.
export type uint32 = number;
export type uint64 = number;
export type owned<Value> = Value;
export function move<Value>(value: owned<Value>): Value { return value; }
