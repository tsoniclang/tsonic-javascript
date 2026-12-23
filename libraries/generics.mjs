import ts from "typescript";
import { instantiate } from "./types.mjs";

const F = ts.TypeFlags;

// What the type parameters of a declaration stand for. Each one is open, which means that the caller chooses, or a type.
export class Generics {
    constructor(self = null, rows = new Map()) {
        this.self = self;
        this.rows = rows;
    }

    row(type) {
        if ((type.flags & F.TypeParameter) === 0) return undefined;
        return type.isThisType ? (this.self === null ? undefined : { type: this.self, loose: false }) : this.rows.get(type);
    }

    // The type with what is known in it, so that TypeScript computes what depends on it. The parameters of a class are not
    // known: a result fits their bounds, but not every input does.
    // `exact` leaves out what stands for its bound. TypeScript can compute another type for a bound than for what fits it:
    // `T extends string[] ? A : B` is `B` for `unknown`.
    settle(checker, type, exact) {
        const known = [...this.rows].filter(([, row]) => row.type !== undefined && !row.loose && (row.exact || !exact)), sources = known.map(([parameter]) => parameter);
        // A default can name other parameters, and a bound its own one.
        for (let round = 0; round < 4 && known.length > 0 && mentions(checker, type, null); round += 1) type = instantiate(checker, type, sources, known.map(([, row]) => row.type));
        return type;
    }

    get open() { return [...this.rows.values()].filter(row => row.name !== undefined); }

    // The parameters of a class. Those with a bound stand for the bound: a result fits it, but not every input does.
    static ofClass(checker, type) {
        const rows = new Map();
        for (const parameter of type.typeParameters ?? []) add(rows, parameter, bound(checker, parameter), true);
        return new Generics(type, rows);
    }

    // The parameters of a signature. `used` are the types of the inputs of one call.
    ofSignature(checker, signature, used) {
        if (signature.typeParameters === undefined) return this;
        const rows = new Map(this.rows);
        for (const parameter of signature.typeParameters) {
            // The type parameters of a constructor are those of its class.
            if (rows.has(parameter)) continue;
            if (used.some(type => mentions(checker, type, parameter))) add(rows, parameter, bound(checker, parameter), false);
            else rows.set(parameter, { type: checker.getDefaultFromTypeParameter(parameter) ?? bound(checker, parameter) ?? checker.getUnknownType(), loose: false, exact: true });
        }
        return new Generics(this.self, rows);
    }
}

// `{}` is no bound: every value that is not absent fits it.
function bound(checker, parameter) {
    const type = checker.getBaseConstraintOfType(parameter);
    return type === undefined || (type.flags & F.Unknown) !== 0 || checker.isTypeAssignableTo(checker.getStringType(), type) && checker.isTypeAssignableTo(checker.getNonPrimitiveType(), type)
        ? undefined : type;
}

function add(rows, parameter, type, loose) {
    if (type !== undefined) { rows.set(parameter, { type, loose }); return; }
    const names = new Set([...rows.values()].map(row => row.name));
    let name = parameter.symbol.name;
    for (let count = 2; names.has(name); count += 1) name = parameter.symbol.name + count;
    rows.set(parameter, { name, index: [...rows.values()].filter(row => row.name !== undefined).length });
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
