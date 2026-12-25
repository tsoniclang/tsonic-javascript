import ts from "typescript";

const F = ts.TypeFlags, computed = F.Conditional | F.IndexedAccess | F.Index | F.Substitution;

export const parts = type => type.isUnion() ? type.types : [type];
// A type that TypeScript computes and that still waits for a type parameter.
export const isOpen = type => (type.flags & computed) !== 0;

// The type with `targets` for the type parameters `sources`. TypeScript does this for the result of a signature that was
// made from another one, and it has no function for a type alone.
export function instantiate(checker, type, sources, targets) {
    const arrayMapper = 1;
    return through(checker, type, { kind: arrayMapper, sources, targets });
}

function through(checker, type, mapper) {
    const make = result => checker.createSignature(undefined, undefined, undefined, [], result, undefined, 0, 0);
    return checker.getReturnTypeOfSignature(Object.assign(make(undefined), { target: make(type), mapper }));
}

// A type that every result of an open type fits, or null if TypeScript does not know one. For a condition these are its two
// sides. What TypeScript itself says is the side for the bound, and another type can have the other one.
export function bounds(checker, type, depth = 0) {
    if (type.flags & F.Substitution) return type.baseType;
    if ((type.flags & F.Conditional) === 0) {
        const bound = checker.getBaseConstraintOfType(type);
        return bound === undefined || isOpen(bound) ? null : bound;
    }
    const { node, inferTypeParameters: inferred = [] } = type.root, sides = [node.trueType, node.falseType].map(side => {
        const own = checker.getTypeFromTypeNode(side), mapped = type.mapper === undefined ? own : through(checker, own, type.mapper);
        return instantiate(checker, mapped, inferred, inferred.map(item => checker.getBaseConstraintOfType(item) ?? checker.getUnknownType()));
    });
    // A side can be a condition too.
    const all = sides.flatMap(parts).map(part => !isOpen(part) ? part : depth > 6 ? null : bounds(checker, part, depth + 1));
    return all.includes(null) ? null : checker.getUnionType(all);
}

// Whether a value of a type fits the target for no choice of the type parameters. `false` also says that it is not known.
export function never(checker, type, target, parameters) {
    if (mentions(checker, type, null)) return false;
    return parts(target).every(part => {
        if (part.isIntersection()) return part.types.some(item => never(checker, type, item, parameters));
        const bound = part.flags & F.TypeParameter ? checker.getBaseConstraintOfType(part) : part;
        // For a primitive type, a mapped type of `T` is this type.
        if (bound === undefined || isOpen(bound) || bound.objectFlags & ts.ObjectFlags.Mapped) return false;
        return !checker.isTypeAssignableTo(type, instantiate(checker, bound, parameters, parameters.map(() => checker.getAnyType())));
    });
}

// Whether a type contains a type parameter, or any one if `parameter` is null.
export function mentions(checker, type, parameter, depth = 0, seen = new Set()) {
    if (seen.has(type)) return false;
    seen.add(type);
    if (depth > 20) return true;
    const inside = other => mentions(checker, other, parameter, depth + 1, seen);
    if (type.flags & F.TypeParameter) return type === parameter || (parameter === null && !type.isThisType);
    if (type.isUnionOrIntersection()) return type.types.some(inside);
    if (type.flags & (F.IndexedAccess | F.Conditional | F.Index | F.Substitution)) return true;
    if (type.aliasTypeArguments?.some(inside)) return true;
    if ((type.flags & F.Object) === 0) return false;
    if (type.target !== undefined && type.symbol !== undefined && (type.symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface))) {
        return checker.getTypeArguments(type).slice(0, type.target.typeParameters?.length ?? 0).some(inside);
    }
    if (checker.isTupleType(type)) return checker.getTypeArguments(type).some(inside);
    if (type.symbol !== undefined && (type.symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface))) return false;
    return type.getCallSignatures().some(row => inside(row.getReturnType()) || row.parameters.some(item => inside(checker.getTypeOfSymbol(item))))
        || checker.getPropertiesOfType(type).some(item => inside(checker.getTypeOfSymbol(item)));
}
