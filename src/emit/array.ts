import { IdList } from "@base/id-list";
import { domainFloat32, domainInt16, domainInt32, domainInt64, domainInt8, domainUInt16, domainUInt32, domainUInt64, domainUInt8,
    type NumericDomain } from "@names/standard";
import { Error, is, type mut } from "@platform/core";
import { ArrayShape, formBoolean, formNull, ListShape, NumberShape, PlainShape, type Shape, type Shapes, UnionShape, wide } from "../layout/shape.js";
import { runtimeMakeBytes } from "../runtime/catalog.js";
import type { Binding } from "../tree/binding.js";
import { Arrow, type Expression } from "../tree/expression.js";
import { type Intrinsic, intrinsicArray, intrinsicBigInt64Array, intrinsicBigUint64Array, intrinsicFloat32Array, intrinsicFloat64Array,
    intrinsicInt16Array, intrinsicInt32Array, intrinsicInt8Array, intrinsicUint16Array, intrinsicUint32Array,
    intrinsicUint8Array } from "../tree/intrinsic.js";
import { TruthLiteral, WideLiteral } from "../tree/literal.js";
import { Routine } from "../tree/routine.js";
import { Return, type Statement } from "../tree/statement.js";
import type { Tree } from "../tree/tree.js";
import { create1, type ExpressionId, integer, invoke1, list, member, nothing } from "./expression.js";
import type { Link } from "./link.js";

// The typed array of a number type, for the shared memory of an `Atomic`.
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

// An array or a list with these elements.
export function arrayOf(link: mut<Link>, shape: ArrayShape | ListShape, items: IdList<Expression>): ExpressionId {
    const values = list(link.tree, items);
    const bytes = is<ListShape>(shape) ? shape.packed : shape.packed;
    if (!bytes) return values;
    const data = create1(link.tree, intrinsicUint8Array, values);
    return is<ListShape>(shape) ? link.invoke1(runtimeMakeBytes, data) : data;
}

// An array of this length whose elements are written later. One of bytes begins with zeros.
export function emptyArray(tree: mut<Tree>, shape: ArrayShape): ExpressionId {
    const length = integer(tree, shape.length);
    return create1(tree, shape.packed ? intrinsicUint8Array : intrinsicArray, length);
}

function zero(tree: mut<Tree>, element: Shape): ExpressionId {
    if (is<NumberShape>(element)) {
        return wide(element.domain) ? tree.expressions.add(new WideLiteral(0, 0, false)) : integer(tree, 0);
    }
    if (is<UnionShape>(element) && element.nullable) return nothing(tree);
    if (is<PlainShape>(element) && element.form.same(formNull)) return nothing(tree);
    if (is<PlainShape>(element) && element.form.same(formBoolean)) return tree.expressions.add(new TruthLiteral(false));
    throw new Error("The type has no zero value");
}

// () => value
function maker(tree: mut<Tree>, value: ExpressionId): ExpressionId {
    let statements = new IdList<Statement>();
    statements.append(tree.addStatement(new Return(value)));
    const body = tree.block(statements);
    const parameters = tree.bindings.run(new IdList<Binding>());
    return tree.expressions.add(new Arrow(new Routine(parameters, body), false));
}

// An array with the zero value of its element type everywhere. Each array inside is an object of its own.
export function zeroArray(tree: mut<Tree>, shapes: Shapes, shape: ArrayShape): ExpressionId {
    const array = emptyArray(tree, shape);
    if (shape.packed || shape.length === 0) return array;
    const element = shapes.at(shape.element);
    const fill = member(tree, array, "fill");
    if (!is<ArrayShape>(element)) {
        const value = zero(tree, element);
        return invoke1(tree, fill, value);
    }
    const none = nothing(tree);
    const places = invoke1(tree, fill, none);
    const inner = zeroArray(tree, shapes, element);
    const make = maker(tree, inner);
    const map = member(tree, places, "map");
    return invoke1(tree, map, make);
}
