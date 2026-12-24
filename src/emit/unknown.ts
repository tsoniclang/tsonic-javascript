import { IdList } from "@base/id-list";
import type { BuiltInTarget } from "@core/call";
import { domainFloat32, type NumericDomain } from "@names/standard";
import type { TypeId } from "@types/type-rows";
import { floating, kindUnknown } from "@types/domains";
import { builtAsNumber, builtAsText, builtAsTruth, builtIsAbsent, builtUnknown } from "@types/operations";
import { Error, is, type mut } from "@platform/core";
import { NumberShape, wide, width } from "../layout/shape.js";
import { runtimeFoundUnknown, runtimeReadFloat, runtimeReadText, runtimeReadTruth, runtimeReadWhole, runtimeReadWideWhole } from "../runtime/catalog.js";
import type { Expression } from "../tree/expression.js";
import { IntegerLiteral, TruthLiteral, WideLiteral } from "../tree/literal.js";
import { operatorCoalesce, operatorEqual } from "../tree/operator.js";
import type { Tree } from "../tree/tree.js";
import { binary, type ExpressionId, integer, nothing } from "./expression.js";
import type { Frame } from "./frame.js";
import { signed } from "./number.js";
import type { Source } from "./source.js";

// An element that is taken out of a list or a map, or null if `value` is `undefined`, because there was none.
export function orNothing(frame: mut<Frame>, source: Source, element: TypeId, value: ExpressionId): ExpressionId {
    if (!source.program.types.kind(element).same(kindUnknown)) {
        const none = nothing(frame.link.tree);
        return binary(frame.link.tree, operatorCoalesce, value, none);
    }
    let inputs = new IdList<Expression>();
    inputs.append(value);
    inputs.append(integer(frame.link.tree, source.layout.tags.at(element)));
    return frame.link.invoke(runtimeFoundUnknown, inputs);
}

// The smallest value of an integer type.
function lowest(tree: mut<Tree>, domain: NumericDomain): ExpressionId {
    const negative = signed(domain);
    if (wide(domain)) return tree.expressions.add(new WideLiteral(negative ? 0x8000_0000 : 0, 0, negative));
    return tree.expressions.add(new IntegerLiteral(negative, negative ? 1 << (width(domain) - 1) : 0));
}

// The largest value of an integer type.
function highest(tree: mut<Tree>, domain: NumericDomain): ExpressionId {
    if (wide(domain)) return tree.expressions.add(new WideLiteral(signed(domain) ? 0x7fff_ffff : 0xffff_ffff, 0xffff_ffff, signed(domain)));
    const bits = signed(domain) ? width(domain) - 1 : width(domain);
    return tree.expressions.add(new IntegerLiteral(false, 0xffff_ffff >> (32 - bits)));
}

// readWhole(value, -128, 127), readWideWhole(value, 0n, 18446744073709551615n) or readFloat(value, true)
function number(frame: mut<Frame>, domain: NumericDomain, value: ExpressionId): ExpressionId {
    let inputs = new IdList<Expression>();
    inputs.append(value);
    if (floating(domain)) {
        inputs.append(frame.link.tree.expressions.add(new TruthLiteral(domain.same(domainFloat32))));
        return frame.link.invoke(runtimeReadFloat, inputs);
    }
    inputs.append(lowest(frame.link.tree, domain));
    inputs.append(highest(frame.link.tree, domain));
    return frame.link.invoke(wide(domain) ? runtimeReadWideWhole : runtimeReadWhole, inputs);
}

// The call of an operation of `Unknown`, or null for another one. The value itself is in the storage of an `Unknown`.
export function unknownCall(frame: mut<Frame>, source: Source, target: BuiltInTarget, value: ExpressionId): ExpressionId | null {
    if (target.operation.same(builtUnknown)) return value;
    if (target.operation.same(builtAsText)) return frame.link.invoke1(runtimeReadText, value);
    if (target.operation.same(builtAsTruth)) return frame.link.invoke1(runtimeReadTruth, value);
    if (target.operation.same(builtIsAbsent)) {
        const none = nothing(frame.link.tree);
        return binary(frame.link.tree, operatorEqual, value, none);
    }
    if (!target.operation.same(builtAsNumber)) return null;
    const shape = source.layout.shapes.at(target.type);
    if (!is<NumberShape>(shape)) throw new Error("Expected a number type");
    return number(frame, shape.domain, value);
}
