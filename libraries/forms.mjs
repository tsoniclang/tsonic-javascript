import ts from "typescript";

const F = ts.TypeFlags;
const has = (type, flags) => (type.flags & flags) !== 0;
const absent = F.Null | F.Undefined | F.Void;

export const refuse = reason => ({ text: null, reason });
const form = (text, type, more = {}) => ({ text, types: [type], values: null, convert: null, handle: null, ...more });

export const parts = type => type.isUnion() ? type.types : [type];

function literal(type) {
    if (type.isStringLiteral() || type.isNumberLiteral()) return type.value;
    return has(type, F.BooleanLiteral) ? type.intrinsicName === "true" : undefined;
}

// Types with the same name in Tsonic that differ in their values: "a" | "b" is a string with two values.
function constants(types, text) {
    return { text, types, values: types.map(literal), convert: null, handle: null };
}

export class Forms {
    constructor(checker) { this.checker = checker; }

    // One type that is not a union.
    single(type) {
        if (has(type, F.Any | F.Unknown)) return form("Unknown", type);
        if (has(type, F.String)) return form("string", type);
        if (has(type, F.Number)) return form("float64", type);
        if (has(type, F.Boolean)) return form("boolean", type);
        if (has(type, F.TypeParameter)) return refuse("a generic signature");
        if (has(type, F.BigIntLike)) return refuse("bigint");
        if (has(type, F.Intersection)) return refuse("an intersection of types");
        if (!has(type, F.Object)) return refuse(this.checker.typeToString(type));
        if (this.checker.isArrayType(type) || this.checker.isTupleType(type)) return refuse("an array");
        if (type.getCallSignatures().length > 0) return refuse("a function");
        const declared = type.symbol?.flags ?? 0;
        if ((declared & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface)) === 0) return refuse("an object without a name");
        if (this.checker.getTypeArguments(type).length > 0) return refuse("a generic type");
        const data = this.isData(type);
        if (data && this.fields(type).some(row => row.text === null && !row.optional)) return refuse("an object with a field that has no form");
        return form(type.symbol.name, type, { convert: data ? "value" : "handle", handle: type });
    }

    // An interface that has only fields, such as the options of a call. It is plain data and is copied.
    isData(type) {
        const members = this.checker.getPropertiesOfType(type);
        return (type.symbol.flags & ts.SymbolFlags.Interface) !== 0 && (type.symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Variable)) === 0
            && members.length > 0 && this.checker.getIndexInfosOfType(type).length === 0
            && members.every(row => (row.flags & ts.SymbolFlags.Property) !== 0 && this.checker.getTypeOfSymbol(row).getCallSignatures().length === 0);
    }

    // The fields of such an interface. A field that can be left out is empty until it is set, and then it is passed.
    fields(type) {
        return this.checker.getPropertiesOfType(type).map(symbol => {
            const optional = (symbol.flags & ts.SymbolFlags.Optional) !== 0, made = this.field(this.checker.getTypeOfSymbol(symbol));
            const text = made.text === null || !optional || made.text.endsWith(" | null") ? made.text : made.text + " | null";
            return { name: symbol.name, optional, ...made, text };
        });
    }

    field(type) {
        const { forms, nullable, reason } = this.input(type);
        if (forms.length === 0) return refuse(reason ?? "always empty");
        if (forms.length > 1 || reason !== null) return refuse("a union of several types");
        const [only] = forms;
        if (only.convert !== null) return refuse("an object inside of another one");
        return { ...only, text: only.text + (nullable ? " | null" : "") };
    }

    // The forms of an input: one for each part of a union that has one. The parts without a form are not used.
    input(type) {
        const strings = [], numbers = [], truths = [], result = [];
        let nullable = false, reason = null;
        for (const part of parts(type)) {
            if (has(part, absent)) { nullable ||= has(part, F.Null); continue; }
            if (part.isStringLiteral()) strings.push(part);
            else if (part.isNumberLiteral()) numbers.push(part);
            else if (has(part, F.BooleanLiteral)) truths.push(part);
            else {
                const made = this.single(part);
                if (made.text === null) reason ??= made.reason; else result.push(made);
            }
        }
        if (truths.length === 2) result.push({ text: "boolean", types: truths, values: null, convert: null, handle: null });
        else if (truths.length === 1) result.push(constants(truths, "boolean"));
        if (strings.length > 0) result.push(constants(strings, "string"));
        if (numbers.length > 0) result.push(constants(numbers, "float64"));
        return { forms: result, nullable, reason };
    }

    // The form of a result. All parts must have one, because any of them can arrive.
    result(type) {
        const texts = new Set(); let nullable = false, convert = null, handle = null;
        for (const part of parts(type)) {
            if (has(part, F.Void) && parts(type).length === 1) return { ...form("void", type) };
            if (has(part, absent)) { nullable = true; continue; }
            let made;
            if (part.isStringLiteral()) made = form("string", part);
            else if (part.isNumberLiteral()) made = form("float64", part);
            else if (has(part, F.BooleanLiteral)) made = form("boolean", part);
            else if (this.checker.isArrayType(part)) made = this.list(part);
            else made = this.single(part);
            if (made.text === null) return made;
            texts.add(made.text);
            if (handle !== null && made.handle !== null && handle.symbol !== made.handle.symbol) return refuse("two types with one name");
            convert ??= made.convert;
            handle ??= made.handle;
        }
        if (texts.size === 0) return refuse("a result that is always empty");
        if (texts.has("Unknown")) return texts.size === 1 ? form("Unknown", type) : refuse("a union with an unknown type");
        if (texts.size > 1) return refuse("a union of several types as the result");
        return { text: [...texts, ...(nullable ? ["null"] : [])].join(" | "), types: [type], values: null, convert, handle };
    }

    list(type) {
        const [item] = this.checker.getTypeArguments(type), made = this.result(item);
        if (made.text === null) return made;
        if (!["string", "float64", "boolean"].includes(made.text)) return refuse("an array of " + this.checker.typeToString(item));
        return form(made.text + "[]", type, { convert: "copy" });
    }
}
