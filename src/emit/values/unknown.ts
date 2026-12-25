import { IdList } from "@base/identity/list";
import type { BuiltInTarget } from "@core/operations/call";
import { domainFloat32, type NumericDomain } from "@names/declarations/standard";
import type { TypeId } from "@types/rows/type-rows";
import { floating, kindUnknown } from "@types/domains/domains";
import { builtAsNumber, builtAsText, builtAsTruth, builtIsAbsent, builtUnknown } from "@types/builtins/operations";
import { Error, is, type mut } from "@platform/core";
import { NumberShape, wide } from "../../layout/model/shape.js";
import { runtimeFoundUnknown, runtimeReadFloat, runtimeReadText, runtimeReadTruth, runtimeReadWhole, runtimeReadWideWhole } from "../../runtime/catalog.js";
import type { Expression } from "../../tree/expression.js";
import { TruthLiteral } from "../../tree/literal.js";
import { operatorCoalesce, operatorEqual } from "../../tree/operator.js";
import { binary, type ExpressionId, integer, nothing } from "../frame/expression.js";
import type { Frame } from "../frame/frame.js";
import { appendLimits } from "./number.js";
import type { Source } from "../frame/source.js";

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

// readWhole(value, -128, 127), readWideWhole(value, 0n, 18446744073709551615n) or readFloat(value, true)
function number(frame: mut<Frame>, domain: NumericDomain, value: ExpressionId): ExpressionId {
    let inputs = new IdList<Expression>();
    inputs.append(value);
    if (floating(domain)) {
        inputs.append(frame.link.tree.expressions.add(new TruthLiteral(domain.same(domainFloat32))));
        return frame.link.invoke(runtimeReadFloat, inputs);
    }
    appendLimits(frame.link.tree, domain, inputs);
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
