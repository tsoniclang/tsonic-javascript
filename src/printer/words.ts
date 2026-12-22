import { scalarAt, sliceUnits, unitLength } from "@platform/strings";
import { unicodeContinue, unicodeStart } from "@platform/unicode";
import type { mut, uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import type { Writer } from "./writer.js";

// Strict module code reserves these as names of bindings. All of them can name a member.
function reserved(text: string): boolean {
    return text === "arguments" || text === "await" || text === "break" || text === "case" || text === "catch"
        || text === "class" || text === "const" || text === "continue" || text === "debugger" || text === "default"
        || text === "delete" || text === "do" || text === "else" || text === "enum" || text === "eval"
        || text === "export" || text === "extends" || text === "false" || text === "finally" || text === "for"
        || text === "function" || text === "if" || text === "implements" || text === "import" || text === "in"
        || text === "instanceof" || text === "interface" || text === "let" || text === "new" || text === "null"
        || text === "package" || text === "private" || text === "protected" || text === "public" || text === "return"
        || text === "static" || text === "super" || text === "switch" || text === "this" || text === "throw"
        || text === "true" || text === "try" || text === "typeof" || text === "var" || text === "void"
        || text === "while" || text === "with" || text === "yield";
}

function starts(scalar: uint32): boolean {
    return scalar === 0x24 || scalar === 0x5f || unicodeStart(scalar);
}

function continues(scalar: uint32): boolean {
    return scalar === 0x24 || scalar === 0x5f || scalar === 0x200c || scalar === 0x200d || unicodeContinue(scalar);
}

function units(scalar: uint32): uint32 { return scalar > 0xffff ? 2 : 1; }

// An IdentifierName of ECMAScript.
export function memberName(text: string): boolean {
    const first = scalarAt(text, 0);
    if (first === null || !starts(first)) return false;
    const length = unitLength(text);
    let offset = units(first);
    while (offset < length) {
        const scalar = scalarAt(text, offset);
        if (scalar === null || !continues(scalar)) return false;
        offset += units(scalar);
    }
    return true;
}

export function bindingName(text: string): boolean { return memberName(text) && !reserved(text); }

function digit(value: uint32): string {
    const text = sliceUnits("0123456789abcdef", value, value + 1);
    if (text === null) throw new Error("Invalid hexadecimal digit");
    return text;
}

// The line separators are valid in strings, but not in every tool that reads the output.
function escape(scalar: uint32): string | null {
    if (scalar === 0x22) return "\\\"";
    if (scalar === 0x5c) return "\\\\";
    if (scalar === 0x2028) return "\\u2028";
    if (scalar === 0x2029) return "\\u2029";
    if (scalar >= 0x20) return null;
    if (scalar === 0x08) return "\\b";
    if (scalar === 0x09) return "\\t";
    if (scalar === 0x0a) return "\\n";
    if (scalar === 0x0c) return "\\f";
    if (scalar === 0x0d) return "\\r";
    return scalar < 16 ? "\\x0" : "\\x1";
}

function copyUnits(out: mut<Writer>, text: string, start: uint32, end: uint32): void {
    if (start === end) return;
    const part = sliceUnits(text, start, end);
    if (part === null) throw new Error("Split a character of the output");
    out.text(part);
}

export function quote(out: mut<Writer>, text: string): void {
    out.text("\"");
    const length = unitLength(text);
    let start: uint32 = 0;
    let offset: uint32 = 0;
    while (offset < length) {
        const scalar = scalarAt(text, offset);
        if (scalar === null) throw new Error("Unpaired surrogate in the output");
        const escaped = escape(scalar);
        if (escaped !== null) {
            copyUnits(out, text, start, offset);
            out.text(escaped);
            if (escaped === "\\x0" || escaped === "\\x1") out.text(digit(scalar % 16));
            start = offset + 1;
        }
        offset += units(scalar);
    }
    copyUnits(out, text, start, length);
    out.text("\"");
}
