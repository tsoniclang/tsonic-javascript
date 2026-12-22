import type { ArithmeticPolicy, ConversionRule, NumericKind, NumericOperator, TypeKind } from "@tsonic/host";
import { decimal, floating, wide } from "./text.js";

export function numeric(kind: TypeKind): NumericKind | null {
    if (kind === "Int8" || kind === "Int16" || kind === "Int32" || kind === "Int64"
        || kind === "UInt8" || kind === "UInt16" || kind === "UInt32" || kind === "UInt64"
        || kind === "Float32" || kind === "Float64") return kind;
    return null;
}

function bits(kind: NumericKind): number {
    if (kind === "Int8" || kind === "UInt8") return 8;
    if (kind === "Int16" || kind === "UInt16") return 16;
    if (kind === "Int64" || kind === "UInt64" || kind === "Float64") return 64;
    return 32;
}

function signed(kind: NumericKind): boolean {
    return kind === "Int8" || kind === "Int16" || kind === "Int32" || kind === "Int64";
}

function big(kind: NumericKind): boolean { return kind === "Int64" || kind === "UInt64"; }

export function literal(kind: NumericKind, high: number, low: number): string {
    if (kind === "Float32" || kind === "Float64") return floating(high, low, kind === "Float32");
    if (big(kind)) return wide(high, low, signed(kind));
    const width = bits(kind);
    const modulus = 2 ** width;
    let value = low % modulus;
    if (signed(kind) && value >= modulus / 2) value -= modulus;
    return value < 0 ? "(" + decimal(value) + ")" : decimal(value);
}

export function arrayClass(kind: NumericKind): string {
    if (kind === "Int64") return "BigInt64Array";
    if (kind === "UInt64") return "BigUint64Array";
    if (kind === "UInt8") return "Uint8Array";
    if (kind === "UInt16") return "Uint16Array";
    if (kind === "UInt32") return "Uint32Array";
    return kind + "Array";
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
    if (big(kind)) return "BigInt." + (signed(kind) ? "asIntN" : "asUintN") + "(64, " + value + ")";
    if (width === 32) return "(" + value + (signed(kind) ? " | 0)" : " >>> 0)");
    if (!signed(kind)) return "(" + value + " & " + decimal(2 ** width - 1) + ")";
    const shift = decimal(32 - width);
    return "((" + value + " << " + shift + ") >> " + shift + ")";
}

// Each helper is emitted once per module. Its operands are evaluated at the call site.
export class Helpers {
    private readonly prefix: string;
    private readonly sources = new Map<string, string>();

    constructor(prefix: string) { this.prefix = prefix; }

    define(key: string, parameters: string, body: string): string {
        const name = this.prefix + key;
        if (!this.sources.has(name)) this.sources.set(name, "function " + name + "(" + parameters + ") {\n" + body + "\n}");
        return name;
    }

    print(): string { return Array.from(this.sources.values()).join("\n\n"); }

    private range(kind: NumericKind, value: string, operation: "Overflow" | "ConversionRange" | "Narrow"): string {
        const magnitude = 2 ** (bits(kind) - (signed(kind) ? 1 : 0));
        const suffix = big(kind) || operation === "Narrow" ? "n" : "";
        const bound = big(kind) ? signed(kind) ? "9223372036854775808" : "18446744073709551616" : decimal(magnitude);
        const lower = signed(kind) ? "-" + bound : "0";
        const failure = operation === "Narrow" ? "Overflow" : operation;
        const result = operation === "Narrow" ? "Number(value)" : big(kind) ? "value" : "value === 0 ? 0 : value";
        const helper = this.define(operation + kind, "value",
            "    if (!(value >= " + lower + suffix + " && value < " + bound + suffix + ")) throw new RangeError(\"" + failure + "\");\n"
            + "    return " + result + ";");
        return helper + "(" + value + ")";
    }

    private count(kind: NumericKind, value: string): string {
        const width = decimal(bits(kind));
        return this.define("shift" + width, "n", "    if (n >= " + width + ") throw new RangeError(\"ShiftRange\");\n"
            + "    return " + (big(kind) ? "BigInt(n)" : "n") + ";") + "(" + value + ")";
    }

    arithmetic(kind: NumericKind, op: NumericOperator, policy: ArithmeticPolicy, left: string, right: string | null): string {
        if (op === "Positive") return left;
        let sign = symbol(op);
        if (right !== null && (op === "Greater" || op === "GreaterEqual" || op === "Less" || op === "LessEqual")) {
            return "(" + left + " " + sign + " " + right + ")";
        }
        if (policy === "IEEE") {
            const value = right === null ? "(" + sign + left + ")" : "(" + left + " " + sign + " " + right + ")";
            return kind === "Float32" ? "Math.fround(" + value + ")" : value;
        }
        const checked = policy === "Checked";
        let value: string;
        if (right === null) value = "(" + sign + left + ")";
        else if (op === "Multiply" && !big(kind) && !checked) {
            value = "Math.imul(" + left + ", " + right + ")";
            if (kind === "Int32") return value;
        } else if (op === "Divide" || op === "Remainder") {
            const divisor = this.define(big(kind) ? "wideDivisor" : "divisor", "d",
                "    if (d === " + (big(kind) ? "0n" : "0") + ") throw new RangeError(\"ZeroDivisor\");\n    return d;");
            value = "(" + left + " " + sign + " " + divisor + "(" + right + "))";
            if (op === "Divide" && !big(kind)) value = "Math.trunc(" + value + ")";
        } else if (op === "ShiftLeft" || op === "ShiftRight") {
            const count = this.count(kind, right);
            if (op === "ShiftRight" && !big(kind) && !signed(kind)) sign = ">>>";
            if (op === "ShiftLeft" && checked && !big(kind)) value = "(" + left + " * (2 ** " + count + "))";
            else value = "(" + left + " " + sign + " " + count + ")";
        } else value = "(" + left + " " + sign + " " + right + ")";
        return checked ? this.range(kind, value, "Overflow") : wrap(kind, value);
    }

    convert(from: NumericKind, to: NumericKind, rule: ConversionRule, policy: ArithmeticPolicy, value: string): string {
        if (rule === "Preserve") return value;
        if (to === "Float32" && big(from)) {
            const round = this.define("round32", "v",
                "    const m = v < 0n ? -v : v;\n"
                + "    if (m < 16777216n) return Number(v);\n"
                + "    let unit = 1n;\n"
                + "    while (m >= unit * 16777216n) unit <<= 1n;\n"
                + "    const high = m / unit, twice = (m % unit) * 2n;\n"
                + "    const up = twice > unit || (twice === unit && (high & 1n) !== 0n);\n"
                + "    const result = Number((up ? high + 1n : high) * unit);\n"
                + "    return v < 0n ? -result : result;");
            return round + "(" + value + ")";
        }
        if (to === "Float32") return "Math.fround(" + value + ")";
        if (to === "Float64") return big(from) ? "Number(" + value + ")" : value;
        if (rule === "TruncateOrFault") {
            const truncated = "Math.trunc(" + value + ")";
            if (!big(to)) return this.range(to, truncated, "ConversionRange");
            const lower = signed(to) ? "-9223372036854775808" : "0";
            const upper = signed(to) ? "9223372036854775808" : "18446744073709551616";
            return this.define("truncate" + to, "v", "    if (!(v >= " + lower + " && v < " + upper
                + ")) throw new RangeError(\"ConversionRange\");\n    return BigInt(v);") + "(" + truncated + ")";
        }
        if (big(from) && !big(to)) {
            if (policy === "Checked") return this.range(to, value, "Narrow");
            const narrow = "BigInt." + (signed(to) ? "asIntN" : "asUintN") + "(" + decimal(bits(to)) + ", " + value + ")";
            return "Number(" + narrow + ")";
        }
        const input = !big(from) && big(to) ? "BigInt(" + value + ")" : value;
        return policy === "Checked" ? this.range(to, input, "Overflow") : wrap(to, input);
    }
}
