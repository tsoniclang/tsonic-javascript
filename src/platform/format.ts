import type { uint32 } from "./core.js";

export function concat(a: string, b: string): string { return a + b; }
export function decimal(value: uint32): string { return String(value); }

export function binaryDigits(high: uint32, low: uint32, single: boolean): string {
    const view = new DataView(new ArrayBuffer(8));
    view.setUint32(0, low, true);
    view.setUint32(4, high, true);
    const value = single ? view.getFloat32(0, true) : view.getFloat64(0, true);
    return Object.is(value, -0) ? "-0" : String(value);
}

export function integerDigits(high: uint32, low: uint32, signed: boolean): string {
    const bits = BigInt(high) << 32n | BigInt(low);
    return String(signed ? BigInt.asIntN(64, bits) : bits);
}
