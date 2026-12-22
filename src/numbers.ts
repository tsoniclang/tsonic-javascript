import type { ArithmeticPolicy, ConversionRule, NumericKind, NumericOperator, TypeKind } from "@tsonic/host";
import { Error, type mut, type uint32 } from "./platform/core.js";
import { type Names, createNames, findName, internName, nameCount } from "./platform/names.js";
import { appendText, createText, finishText, type TextPieces } from "./platform/characters.js";
import { concat, decimal, floating, join3, join4, join5, join6, wide } from "./text.js";

export function numeric(kind: TypeKind): NumericKind | null {
    if (kind === "Int8" || kind === "Int16" || kind === "Int32" || kind === "Int64"
        || kind === "UInt8" || kind === "UInt16" || kind === "UInt32" || kind === "UInt64"
        || kind === "Float32" || kind === "Float64") return kind;
    return null;
}

function bits(kind: NumericKind): uint32 {
    if (kind === "Int8" || kind === "UInt8") return 8;
    if (kind === "Int16" || kind === "UInt16") return 16;
    if (kind === "Int64" || kind === "UInt64" || kind === "Float64") return 64;
    return 32;
}

function signed(kind: NumericKind): boolean {
    return kind === "Int8" || kind === "Int16" || kind === "Int32" || kind === "Int64";
}

function big(kind: NumericKind): boolean { return kind === "Int64" || kind === "UInt64"; }

export function literal(kind: NumericKind, high: uint32, low: uint32): string {
    if (kind === "Float32" || kind === "Float64") return floating(high, low, kind === "Float32");
    if (big(kind)) return wide(high, low, signed(kind));
    const width = bits(kind);
    let mask: uint32 = 0xffff_ffff;
    if (width === 8) mask = 255;
    else if (width === 16) mask = 65535;
    const value = width === 32 ? low : low & mask;
    if (!signed(kind)) return decimal(value);
    if (width === 32 ? value < 0x8000_0000 : value <= (mask >> 1)) return decimal(value);
    return join3("(-", decimal(mask - value + 1), ")");
}

function upperBound(kind: NumericKind): string {
    if (kind === "Int8") return "128";
    if (kind === "UInt8") return "256";
    if (kind === "Int16") return "32768";
    if (kind === "UInt16") return "65536";
    if (kind === "Int32") return "2147483648";
    if (kind === "UInt32") return "4294967296";
    if (kind === "Int64") return "9223372036854775808";
    if (kind === "UInt64") return "18446744073709551616";
    throw new Error("Expected integer range");
}

export function arrayClass(kind: NumericKind): string {
    if (kind === "Int64") return "BigInt64Array";
    if (kind === "UInt64") return "BigUint64Array";
    if (kind === "UInt8") return "Uint8Array";
    if (kind === "UInt16") return "Uint16Array";
    if (kind === "UInt32") return "Uint32Array";
    return concat(kind, "Array");
}

function symbol(op: NumericOperator): string {
    if (op === "Add" || op === "Positive") return "+";
    if (op === "Subtract" || op === "Negate") return "-";
    if (op === "Multiply") return "*";
    if (op === "Divide") return "/";
    if (op === "Remainder") return "%";
    if (op === "BitAnd") return "&";
    if (op === "BitOr") return "|";
    if (op === "BitXor") return "^";
    if (op === "Complement") return "~";
    if (op === "ShiftLeft") return "<<";
    if (op === "ShiftRight") return ">>";
    if (op === "Less") return "<";
    if (op === "LessEqual") return "<=";
    if (op === "Greater") return ">";
    if (op === "GreaterEqual") return ">=";
    throw new Error("Unknown numeric operator");
}

function wrap(kind: NumericKind, value: string): string {
    const width = bits(kind);
    if (big(kind)) return join5("BigInt.", (signed(kind) ? "asIntN" : "asUintN"), "(64, ", value, ")");
    if (width === 32) return join3("(", value, (signed(kind) ? " | 0)" : " >>> 0)"));
    if (!signed(kind)) return join5("(", value, " & ", (width === 8 ? "255" : "65535"), ")");
    const shift = (width === 8 ? "24" : "16");
    return concat(join3("((", value, " << "), join4(shift, ") >> ", shift, ")"));
}

// Only the failure branch allocates an error. Shared helpers take the
// checked operation and source coordinates from each individual call.
export const faultParameters = ", operation, packageInstance, source, start, end";

export function fault(category: string): string {
    const error = category === "LockReentry" ? "Error" : "RangeError";
    return join6("{ const fault = new ", error, "(\"", category, "\"); fault.category = fault.message; ",
        concat("fault.operation = operation; fault.packageInstance = packageInstance; ",
            "fault.source = source; fault.start = start; fault.end = end; throw fault; }"));
}

function guarded(helper: string, value: string, site: string): string {
    return join6(helper, "(", value, ", ", site, ")");
}

// Each helper is emitted once per module. Its operands are evaluated at the call site.
export class Helpers {
    private readonly prefix: string;
    private names: Names;
    private sources: TextPieces;

    constructor(prefix: string) {
        this.prefix = prefix;
        this.names = createNames();
        this.sources = createText();
    }

    define(this: mut<Helpers>, key: string, parameters: string, body: string): string {
        const name = concat(this.prefix, key);
        if (findName(this.names, name) !== null) return name;
        if (nameCount(this.names) !== 0) appendText(this.sources, "\n\n");
        if (internName(this.names, name) === null) throw new Error("Exhausted helper names");
        appendText(this.sources, concat(join3("function ", name, "("), join4(parameters, ") {\n", body, "\n}")));
        return name;
    }

    print(): string { return finishText(this.sources); }

    private range(this: mut<Helpers>, kind: NumericKind, value: string, operation: string, site: string): string {
        const suffix = big(kind) || operation === "Narrow" ? "n" : "";
        const bound = upperBound(kind);
        const lower = signed(kind) ? concat("-", bound) : "0";
        const failure = operation === "Narrow" ? "Overflow" : operation;
        const result = operation === "Narrow" ? "Number(value)" : big(kind) ? "value" : "value === 0 ? 0 : value";
        const helper = this.define(concat(operation, kind), concat("value", faultParameters),
            concat(join5("    if (!(value >= ", lower, suffix, " && value < ", bound),
                join6(suffix, ")) ", fault(failure), "\n    return ", result, ";")));
        return guarded(helper, value, site);
    }

    private count(this: mut<Helpers>, kind: NumericKind, value: string, site: string): string {
        const width = decimal(bits(kind));
        const check = join6("    if (n >= ", width, ") ", fault("ShiftRange"), "\n    return ",
            big(kind) ? "BigInt(n);" : "n;");
        return guarded(this.define(concat("shift", width), concat("n", faultParameters), check), value, site);
    }

    arithmetic(this: mut<Helpers>, kind: NumericKind, op: NumericOperator, policy: ArithmeticPolicy, left: string, right: string | null,
        site: string): string {
        if (op === "Positive") return left;
        let sign = symbol(op);
        if (right !== null && (op === "Greater" || op === "GreaterEqual" || op === "Less" || op === "LessEqual")) {
            return concat(join3("(", left, " "), join4(sign, " ", right, ")"));
        }
        if (policy === "IEEE") {
            const value = right === null ? join4("(", sign, left, ")") : concat(join3("(", left, " "), join4(sign, " ", right, ")"));
            return kind === "Float32" ? join3("Math.fround(", value, ")") : value;
        }
        const checked = policy === "Checked";
        let value = "";
        if (right === null) value = join4("(", sign, left, ")");
        else if (op === "Multiply" && !big(kind) && !checked) {
            value = join5("Math.imul(", left, ", ", right, ")");
            if (kind === "Int32") return value;
        } else if (op === "Divide" || op === "Remainder") {
            const divisor = this.define(big(kind) ? "wideDivisor" : "divisor", concat("d", faultParameters),
                join5("    if (d === ", big(kind) ? "0n" : "0", ") ", fault("ZeroDivisor"), "\n    return d;"));
            value = concat(join4("(", left, " ", sign), join3(" ", guarded(divisor, right, site), ")"));
            if (op === "Divide" && !big(kind)) value = join3("Math.trunc(", value, ")");
        } else if (op === "ShiftLeft" || op === "ShiftRight") {
            const count = this.count(kind, right, site);
            if (op === "ShiftRight" && !big(kind) && !signed(kind)) sign = ">>>";
            if (op === "ShiftLeft" && checked && !big(kind)) value = join5("(", left, " * (2 ** ", count, "))");
            else value = concat(join3("(", left, " "), join4(sign, " ", count, ")"));
        } else value = concat(join3("(", left, " "), join4(sign, " ", right, ")"));
        return checked ? this.range(kind, value, "Overflow", site) : wrap(kind, value);
    }

    convert(this: mut<Helpers>, from: NumericKind, to: NumericKind, rule: ConversionRule, policy: ArithmeticPolicy, value: string,
        site: string): string {
        if (rule === "Preserve") return value;
        if (to === "Float32" && big(from)) {
            const round = this.define("round32", "v",
                join6("    const m = v < 0n ? -v : v;\n    if (m < 16777216n) return Number(v);\n    let unit = 1n;\n",
                "    while (m >= unit * 16777216n) unit <<= 1n;\n",
                "    const high = m / unit, twice = (m % unit) * 2n;\n",
                "    const up = twice > unit || (twice === unit && (high & 1n) !== 0n);\n",
                "    const result = Number((up ? high + 1n : high) * unit);\n",
                "    return v < 0n ? -result : result;"));
            return join4(round, "(", value, ")");
        }
        if (to === "Float32") return join3("Math.fround(", value, ")");
        if (to === "Float64") return big(from) ? join3("Number(", value, ")") : value;
        if (rule === "TruncateOrFault") {
            const truncated = join3("Math.trunc(", value, ")");
            if (!big(to)) return this.range(to, truncated, "ConversionRange", site);
            const lower = signed(to) ? "-9223372036854775808" : "0";
            const upper = upperBound(to);
            const check = concat(join4("    if (!(v >= ", lower, " && v < ", upper),
                join3(")) ", fault("ConversionRange"), "\n    return BigInt(v);"));
            return guarded(this.define(concat("truncate", to), concat("v", faultParameters), check), truncated, site);
        }
        if (big(from) && !big(to)) {
            if (policy === "Checked") return this.range(to, value, "Narrow", site);
            const narrow = concat(join3("BigInt.", (signed(to) ? "asIntN" : "asUintN"), "("), join4(decimal(bits(to)), ", ", value, ")"));
            return join3("Number(", narrow, ")");
        }
        const input = !big(from) && big(to) ? join3("BigInt(", value, ")") : value;
        return policy === "Checked" ? this.range(to, input, "Overflow", site) : wrap(to, input);
    }
}
