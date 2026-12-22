import { item, rowCount, type List } from "./platform/rows.js";
import { Error, type uint32 } from "./platform/core.js";
import { binaryDigits, concat, decimal, integerDigits } from "./platform/format.js";
import { appendText, createText, finishText, findUnits, scalarAt, sliceUnits, startsAt, unicodeContinue, unicodeStart,
    unitLength } from "./platform/characters.js";

export { concat, decimal } from "./platform/format.js";

export function join3(a: string, b: string, c: string): string {
    return concat(concat(a, b), c);
}

export function join4(a: string, b: string, c: string, d: string): string {
    return concat(concat(a, b), concat(c, d));
}

export function join5(a: string, b: string, c: string, d: string, e: string): string {
    return concat(join3(a, b, c), concat(d, e));
}

export function join6(a: string, b: string, c: string, d: string, e: string, f: string): string {
    return concat(join3(a, b, c), join3(d, e, f));
}

export function join(parts: List<string>, delimiter: string): string {
    let result = createText();
    for (let i: uint32 = 0; i < rowCount(parts); i += 1) {
        if (i !== 0) appendText(result, delimiter);
        appendText(result, item(parts, i));
    }
    return finishText(result);
}

export function slice(text: string, start: uint32, end: uint32): string {
    const part = sliceUnits(text, start, end);
    if (part === null) throw new Error("Invalid output slice");
    return part;
}

export function indent(body: string): string {
    let start: uint32 = 0;
    let parts = createText();
    while (true) {
        const next = findUnits(body, "\n", start);
        if (next === null) {
            if (start === 0) return body;
            appendText(parts, slice(body, start, unitLength(body)));
            return finishText(parts);
        }
        appendText(parts, slice(body, start, next + 1));
        start = next + 1;
        appendText(parts, "    ");
    }
}

function escapeCode(value: uint32): string | null {
    if (value === 34) return "\\\"";
    if (value === 92) return "\\\\";
    if (value === 0x2028) return "\\u2028";
    if (value === 0x2029) return "\\u2029";
    if (value > 31) return null;
    if (value === 8) return "\\b";
    if (value === 9) return "\\t";
    if (value === 10) return "\\n";
    if (value === 12) return "\\f";
    if (value === 13) return "\\r";
    const digit = value % 16;
    return concat(value < 16 ? "\\u000" : "\\u001", slice("0123456789abcdef", digit, digit + 1));
}

// A computed key is necessary only where literal syntax would change
// the object's prototype instead of defining the requested data field.
export function fieldKey(name: string): string {
    return name === "__proto__" ? '["__proto__"]' : quote(name);
}

export function quote(text: string): string {
    const end = unitLength(text);
    let parts = createText();
    appendText(parts, "\"");
    let start: uint32 = 0;
    let offset: uint32 = 0;
    while (offset < end) {
        const code = scalarAt(text, offset);
        if (code === null) throw new Error("Invalid output character");
        const escaped = escapeCode(code);
        if (escaped !== null) {
            if (start !== offset) appendText(parts, slice(text, start, offset));
            appendText(parts, escaped);
            start = offset + 1;
        }
        if (code > 65535) offset += 2;
        else offset += 1;
    }
    if (start < end) appendText(parts, start === 0 ? text : slice(text, start, end));
    appendText(parts, "\"");
    return finishText(parts);
}

function signedLiteral(value: string): string {
    return startsAt(value, 0, "-") ? concat("(", concat(value, ")")) : value;
}

export function floating(high: uint32, low: uint32, single: boolean): string {
    const value = binaryDigits(high, low, single);
    if (value === "NaN") return "(0/0)";
    if (value === "Infinity") return "(1/0)";
    if (value === "-Infinity") return "(-1/0)";
    return signedLiteral(value);
}

export function wide(high: uint32, low: uint32, signed: boolean): string {
    return signedLiteral(concat(integerDigits(high, low, signed), "n"));
}

function reserved(text: string): boolean {
    return text === "arguments" || text === "eval" || text === "await" || text === "break" || text === "case"
        || text === "catch" || text === "class" || text === "const" || text === "continue" || text === "debugger"
        || text === "default" || text === "delete" || text === "do" || text === "else" || text === "enum"
        || text === "export" || text === "extends" || text === "false" || text === "finally" || text === "for"
        || text === "function" || text === "if" || text === "implements" || text === "import" || text === "in"
        || text === "instanceof" || text === "interface" || text === "let" || text === "new" || text === "null"
        || text === "package" || text === "private" || text === "protected" || text === "public" || text === "return"
        || text === "static" || text === "super" || text === "switch" || text === "this" || text === "throw"
        || text === "true" || text === "try" || text === "typeof" || text === "var" || text === "void"
        || text === "while" || text === "with" || text === "yield";
}

export function identifier(text: string): boolean {
    const length = unitLength(text);
    if (length === 0 || reserved(text)) return false;
    let offset: uint32 = 0;
    while (offset < length) {
        const code = scalarAt(text, offset);
        if (code === null) return false;
        if (code !== 36 && code !== 95) {
            if (offset === 0) {
                if (!unicodeStart(code)) return false;
            } else if (code !== 0x200c && code !== 0x200d && !unicodeContinue(code)) return false;
        }
        if (code > 65535) offset += 2;
        else offset += 1;
    }
    return true;
}

function intrinsic(text: string): boolean {
    if (text === "Math" || text === "Number" || text === "BigInt" || text === "Array" || text === "Object"
        || text === "Error" || text === "RangeError" || text === "Atomics" || text === "DataView"
        || text === "queueMicrotask" || text === "SharedArrayBuffer" || text === "globalThis") return true;
    const length = unitLength(text);
    if (length <= 5 || !startsAt(text, length - 5, "Array")) return false;
    for (let index: uint32 = 0; index < length - 5; index += 1) {
        const code = scalarAt(text, index);
        if (code === null || (code < 48 || (code > 57 && code < 65) || (code > 90 && code < 97) || code > 122)) return false;
    }
    return true;
}

export function bindingName(source: string, prefix: string, slot: uint32): string {
    return identifier(source) && !intrinsic(source) ? source : concat(prefix, concat("binding", decimal(slot)));
}

// ECMAScript WhiteSpace and LineTerminator, used for provider labels.
export function nonblank(text: string): boolean {
    const length = unitLength(text);
    for (let i: uint32 = 0; i < length; i += 1) {
        const code = scalarAt(text, i);
        if (code === null) return true;
        if ((code >= 9 && code <= 13) || code === 32 || code === 160 || code === 0x1680
            || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029
            || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff) continue;
        return true;
    }
    return false;
}

export function joinReversed(parts: List<string>, delimiter: string): string {
    let result = createText();
    const size = rowCount(parts);
    for (let i = size; i > 0; i -= 1) {
        if (i !== size) appendText(result, delimiter);
        appendText(result, item(parts, i - 1));
    }
    return finishText(result);
}

// Remove the braces and, for a nested arrow block, its final indentation.
export function interior(code: string, trim: boolean): string {
    let end = unitLength(code) - 1;
    if (trim) {
        while (end > 1) {
            const last = scalarAt(code, end - 1);
            if (last === null || (last !== 32 && last !== 10)) break;
            end -= 1;
        }
    }
    return slice(code, 1, end);
}
