import ts from "typescript";
import { instantiate, isOpen, parts } from "./types.mjs";

const { Any, TypeParameter, Void } = ts.TypeFlags, E = ts.ElementFlags;

export const isName = name => /^[A-Za-z_$][\w$]*$/.test(name) && !name.startsWith("__");

// The words that the language does not take as the name of a declaration or of an input.
const reserved = new Set(`do if in for let new try var case else enum eval null this true void with await break catch class const false super throw while
    yield delete export import public return static switch typeof default extends finally package private continue debugger function arguments interface
    protected implements instanceof`.split(/\s+/));

export const isReserved = name => reserved.has(name);

// A name for a declaration or an input: the same one, or one with `_` in front of it if it is a reserved word or taken.
export function freeName(name, taken) {
    let free = isReserved(name) ? "_" + name : name;
    while (free !== name && taken(free)) free = "_" + free;
    return free;
}

// The places of the inputs of a signature. There are several lists if the type of `...rest` is a union. In a place: the
// name, the type, whether it can be left out (`optional`), and whether any number of values can stand there (`rest`).
// `list` is the type of a list with all of them, and `whole` the type of `...rest` as it is written. If the number of
// places is not known, the last one has `open`.
export function placesOf(checker, signature) {
    const nodes = signature.declaration?.parameters?.filter(row => row.name.getText() !== "this"), places = [];
    for (const [index, symbol] of signature.parameters.entries()) {
        const node = nodes?.[index], name = isName(symbol.name) ? freeName(symbol.name, own => signature.parameters.some(row => row.name === own)) : "input" + index, type = checker.getTypeOfSymbol(symbol);
        if (node?.dotDotDotToken !== undefined) return tails(checker, bounded(checker, signature, type), name).map(tail => [...places, ...tail.map(row => ({ ...row, whole: type }))]);
        places.push({ name, type, optional: node?.questionToken !== undefined || node?.initializer !== undefined, rest: false });
    }
    return [places];
}

// The type of `...rest` if it is a type parameter or depends on one: that for the bounds of all parameters.
function bounded(checker, signature, type) {
    if (type.flags & TypeParameter) return checker.getBaseConstraintOfType(type) ?? type;
    const sources = signature.typeParameters ?? [];
    return parts(type).some(isOpen) ? instantiate(checker, type, sources, sources.map(item => checker.getBaseConstraintOfType(item) ?? checker.getUnknownType())) : type;
}

function tails(checker, type, name) {
    if (type.isUnion()) return type.types.flatMap(part => tails(checker, part, name));
    if (type.flags & Any) return [[{ name, type, optional: false, rest: true, list: checker.createArrayType(type) }]];
    if (checker.isArrayType(type)) return [[{ name, type: checker.getTypeArguments(type)[0], optional: false, rest: true, list: type }]];
    const open = { name, type, optional: false, rest: true, open: true };
    if (!checker.isTupleType(type)) return [[open]];
    const { elementFlags, labeledElementDeclarations } = type.target, types = checker.getTypeArguments(type), places = [];
    for (const [index, flags] of elementFlags.entries()) {
        const label = labeledElementDeclarations?.[index]?.name?.getText(), rest = (flags & E.Rest) !== 0;
        // Behind an element that repeats, the number of a place says nothing.
        if (flags & E.Variadic || (rest && index + 1 < elementFlags.length)) return [[...places, open]];
        places.push({ name: label !== undefined && isName(label) && !isReserved(label) ? label : rest ? name : name + index, type: types[index], optional: (flags & E.Optional) !== 0, rest, list: rest ? checker.createArrayType(types[index]) : undefined });
    }
    return [places];
}

// The fewest values with which the signature can be called.
export const fewest = places => places.findLastIndex(item => !item.optional && !item.rest) + 1;

// The type of `this` if the signature cannot be called with an object of the type `receiver`, else null. Without an
// object `receiver` is null.
export function unfit(checker, signature, receiver) {
    const symbol = signature.thisParameter;
    if (symbol === undefined) return null;
    const type = checker.getTypeOfSymbol(symbol);
    // `this: void` says that the function does not use it.
    if (type.flags & Void || (type.isThisType ? receiver !== null : checker.isTypeAssignableTo(receiver ?? checker.getUndefinedType(), type))) return null;
    return checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation);
}
