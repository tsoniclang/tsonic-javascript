import type { IdList } from "@base/id-list";
import { domainFloat32, domainInt16, domainInt32, domainInt64, domainInt8, domainUInt16, domainUInt32, domainUInt64, domainUInt8,
    type NumericDomain } from "@names/standard";
import { is, type mut } from "tsonic/core";
import { Error } from "tsonic/resources";
import { type ArrayShape, formBoolean, formNull, PlainShape, type Shape, UnionShape } from "../layout/shape.js";
import type { Expression } from "../tree/expression.js";
import { type Intrinsic, intrinsicArray, intrinsicBigInt64Array, intrinsicBigUint64Array, intrinsicFloat32Array, intrinsicFloat64Array,
    intrinsicInt16Array, intrinsicInt32Array, intrinsicInt8Array, intrinsicUint16Array, intrinsicUint32Array,
    intrinsicUint8Array } from "../tree/intrinsic.js";
import { TruthLiteral } from "../tree/literal.js";
import type { Tree } from "../tree/tree.js";
import { create1, type ExpressionId, integer, invoke1, list, member, nothing } from "./expression.js";

// The typed array of a number type.
export function packed(domain: NumericDomain): Intrinsic {
    if (domain.same(domainInt8)) return intrinsicInt8Array;
    if (domain.same(domainInt16)) return intrinsicInt16Array;
    if (domain.same(domainInt32)) return intrinsicInt32Array;
    if (domain.same(domainInt64)) return intrinsicBigInt64Array;
    if (domain.same(domainUInt8)) return intrinsicUint8Array;
    if (domain.same(domainUInt16)) return intrinsicUint16Array;
    if (domain.same(domainUInt32)) return intrinsicUint32Array;
    if (domain.same(domainUInt64)) return intrinsicBigUint64Array;
    return domain.same(domainFloat32) ? intrinsicFloat32Array : intrinsicFloat64Array;
}

export function arrayOf(tree: mut<Tree>, shape: ArrayShape, items: IdList<Expression>): ExpressionId {
    const values = list(tree, items);
    const domain = shape.packed;
    return domain === null ? values : create1(tree, packed(domain), values);
}

// An array of this length whose elements are written later. A typed array begins with zeros.
export function emptyArray(tree: mut<Tree>, shape: ArrayShape): ExpressionId {
    const domain = shape.packed;
    const length = integer(tree, shape.length);
    return create1(tree, domain === null ? intrinsicArray : packed(domain), length);
}

// The zero value of a type whose elements are not numbers.
function zero(tree: mut<Tree>, element: Shape): ExpressionId {
    if (is<UnionShape>(element) && element.nullable) return nothing(tree);
    if (is<PlainShape>(element) && element.form.same(formNull)) return nothing(tree);
    if (is<PlainShape>(element) && element.form.same(formBoolean)) return tree.expressions.add(new TruthLiteral(false));
    throw new Error("The type has no zero value");
}

export function zeroArray(tree: mut<Tree>, shape: ArrayShape, element: Shape): ExpressionId {
    const array = emptyArray(tree, shape);
    if (shape.packed !== null || shape.length === 0) return array;
    const fill = member(tree, array, "fill");
    const value = zero(tree, element);
    return invoke1(tree, fill, value);
}
