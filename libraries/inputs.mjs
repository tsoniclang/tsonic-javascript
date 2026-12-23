import ts from "typescript";

const { Any, Void } = ts.TypeFlags, E = ts.ElementFlags;

export const isName = name => /^[A-Za-z_$][\w$]*$/.test(name) && !name.startsWith("__");

// The places of the inputs of a signature. There are several lists if the type of `...rest` is a union. In a place: the
// name, the type, whether it can be left out (`optional`), and whether any number of values can stand there (`rest`).
// `list` is the type of all of them if they are the whole `...rest`. If the number of places is not known, the last one
// has `open`.
export function placesOf(checker, signature) {
    const nodes = signature.declaration?.parameters?.filter(row => row.name.getText() !== "this"), places = [];
    for (const [index, symbol] of signature.parameters.entries()) {
        const node = nodes?.[index], name = isName(symbol.name) ? symbol.name : "input" + index, type = checker.getTypeOfSymbol(symbol);
        if (node?.dotDotDotToken !== undefined) return tails(checker, type, name).map(tail => [...places, ...tail]);
        places.push({ name, type, optional: node?.questionToken !== undefined || node?.initializer !== undefined, rest: false });
    }
    return [places];
}

function tails(checker, type, name) {
    if (type.isUnion()) return type.types.flatMap(part => tails(checker, part, name));
    if (type.flags & Any) return [[{ name, type, optional: false, rest: true }]];
    if (checker.isArrayType(type)) return [[{ name, type: checker.getTypeArguments(type)[0], optional: false, rest: true, list: type }]];
    const open = { name, type, optional: false, rest: true, open: true };
    if (!checker.isTupleType(type)) return [[open]];
    const { elementFlags, labeledElementDeclarations } = type.target, types = checker.getTypeArguments(type), places = [];
    for (const [index, flags] of elementFlags.entries()) {
        const label = labeledElementDeclarations?.[index]?.name?.getText(), rest = (flags & E.Rest) !== 0;
        // Behind an element that repeats, the number of a place says nothing.
        if (flags & E.Variadic || (rest && index + 1 < elementFlags.length)) return [[...places, open]];
        places.push({ name: label !== undefined && isName(label) ? label : rest ? name : name + index, type: types[index], optional: (flags & E.Optional) !== 0, rest });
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
