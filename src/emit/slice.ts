import { IdList } from "@base/id-list";
import type { OperationId } from "@core/operation";
import type { TypeId } from "@types/type-rows";
import { Error, is, type mut } from "@platform/core";
import { ArrayShape, ListShape, SliceShape } from "../layout/shape.js";
import { runtimeCheckPart } from "../runtime/catalog.js";
import { type Expression, FieldValue } from "../tree/expression.js";
import { operatorAdd, operatorSubtract } from "../tree/operator.js";
import { Evaluate } from "../tree/statement.js";
import { faultSite } from "./compute.js";
import { binary, type ExpressionId, integer, member, object } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Source } from "./source.js";

// The number of elements of an array, a list or a slice.
export function countOf(frame: mut<Frame>, source: Source, type: TypeId, value: ExpressionId): ExpressionId {
    const shape = source.layout.shapes.at(type);
    if (is<ArrayShape>(shape)) return integer(frame.link.tree, shape.length);
    const named = is<SliceShape>(shape) || (is<ListShape>(shape) && shape.packed);
    return member(frame.link.tree, value, named ? "count" : "length");
}

function view(frame: mut<Frame>, data: ExpressionId, start: ExpressionId, count: ExpressionId): ExpressionId {
    let fields = new IdList<FieldValue>();
    fields.append(frame.link.tree.fields.add(new FieldValue("data", data)));
    fields.append(frame.link.tree.fields.add(new FieldValue("start", start)));
    fields.append(frame.link.tree.fields.add(new FieldValue("count", count)));
    return object(frame.link.tree, fields);
}

// The whole, or the part from the second input up to the third one. The inputs are names already.
export function sliceOf(frame: mut<Frame>, source: Source, id: OperationId, type: TypeId, inputs: IdList<Expression>): ExpressionId {
    const value = inputs.at(0);
    const shape = source.layout.shapes.at(type);
    const sliced = is<SliceShape>(shape);
    if (sliced && inputs.count() === 1) return value;
    const data = sliced || (is<ListShape>(shape) && shape.packed) ? member(frame.link.tree, value, "data") : value;
    const count = countOf(frame, source, type, value);
    const zero = integer(frame.link.tree, 0);
    if (inputs.count() === 1) return view(frame, data, zero, count);
    const from = inputs.at(1);
    const open = inputs.count() === 2;
    let checked = new IdList<Expression>();
    checked.append(count);
    checked.append(open ? zero : from);
    checked.append(open ? from : inputs.at(2));
    const site = faultSite(source, id, "Slice");
    frame.locate(checked, site);
    const check = frame.link.invoke(runtimeCheckPart, checked);
    frame.statement(new Evaluate(check));
    const base = sliced ? member(frame.link.tree, value, "start") : zero;
    const start = sliced ? binary(frame.link.tree, operatorAdd, base, from) : from;
    const left = binary(frame.link.tree, operatorSubtract, open ? count : inputs.at(2), from);
    return view(frame, data, start, left);
}
