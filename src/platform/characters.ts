import type { uint32 } from "./core.js";

export function unicodeStart(scalar: uint32): boolean { return /^\p{ID_Start}$/u.test(String.fromCodePoint(scalar)); }
export function unicodeContinue(scalar: uint32): boolean { return /^\p{ID_Continue}$/u.test(String.fromCodePoint(scalar)); }
export function unitLength(text: string): uint32 { return text.length; }
export function scalarAt(text: string, offset: uint32): uint32 | null { return text.codePointAt(offset) ?? null; }
export function sliceUnits(text: string, start: uint32, end: uint32): string | null {
    return start > end || end > text.length ? null : text.slice(start, end);
}
export function findUnits(text: string, part: string, start: uint32): uint32 | null {
    const offset = text.indexOf(part, start);
    return offset < 0 ? null : offset;
}
export function startsAt(text: string, start: uint32, prefix: string): boolean { return text.startsWith(prefix, start); }
export type TextPieces = string[];
export function createText(): TextPieces { return []; }
export function appendText(parts: string[], part: string): void { parts.push(part); }
export function finishText(parts: string[]): string { return parts.join(""); }
