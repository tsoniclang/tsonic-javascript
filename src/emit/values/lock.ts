import { IdList } from "@base/identity/list";
import type { OperationId } from "@core/operations/operation";
import type { TypeId } from "@types/rows/type-rows";
import { Error, is, type mut } from "@platform/core";
import type { Layout } from "../../layout/layout.js";
import { formBoolean, NumberShape, ResourceShape } from "../../layout/model/shape.js";
import { wayAcross, wayLocal } from "../../layout/counts.js";
import { type RuntimeFunction, runtimeCreateAtomic, runtimeCreateMutex, runtimeCreateMutexAcross, runtimeKeepLocal, runtimeLock, runtimeLockAcross,
    runtimeUnlock, runtimeUnlockAcross } from "../../runtime/catalog.js";
import { Assign, type Expression, FieldValue } from "../../tree/expression.js";
import { intrinsicAtomicsLoad, intrinsicAtomicsStore, intrinsicUint8Array } from "../../tree/intrinsic.js";
import { operatorNotEqual } from "../../tree/operator.js";
import { packed } from "./array.js";
import { binary, type ExpressionId, integer, invoke, member, object, reference } from "../frame/expression.js";
import type { Frame } from "../frame/frame.js";
import type { Link } from "../frame/link.js";
import { faultSite, type Source } from "../frame/source.js";

function payloadOf(layout: Layout, type: TypeId): TypeId {
    const shape = layout.shapes.at(type);
    const payload = is<ResourceShape>(shape) ? shape.payload : null;
    if (payload === null) throw new Error("Expected a resource with a value");
    return payload;
}

function invoke1(link: mut<Link>, needed: RuntimeFunction, input: ExpressionId): ExpressionId {
    let inputs = new IdList<Expression>();
    inputs.append(input);
    return link.invoke(needed, inputs);
}

// { value }, or createAtomic(Int32Array, value) with a byte for a boolean.
export function createAtomic(link: mut<Link>, layout: Layout, type: TypeId, value: ExpressionId): ExpressionId {
    if (!layout.threads.at(type).same(wayAcross)) {
        let fields = new IdList<FieldValue>();
        fields.append(link.tree.fields.add(new FieldValue("value", value)));
        return object(link.tree, fields);
    }
    const shape = layout.shapes.at(payloadOf(layout, type));
    let inputs = new IdList<Expression>();
    inputs.append(link.tree.expressions.add(is<NumberShape>(shape) ? packed(shape.domain) : intrinsicUint8Array));
    inputs.append(value);
    return link.invoke(runtimeCreateAtomic, inputs);
}

// cell.value, or Atomics.load(cell, 0)
export function loadAtomic(link: mut<Link>, layout: Layout, type: TypeId, cell: ExpressionId): ExpressionId {
    if (!layout.threads.at(type).same(wayAcross)) return member(link.tree, cell, "value");
    let inputs = new IdList<Expression>();
    inputs.append(cell);
    inputs.append(integer(link.tree, 0));
    const target = link.tree.expressions.add(intrinsicAtomicsLoad);
    const value = invoke(link.tree, target, inputs);
    if (!layout.shapes.form(payloadOf(layout, type)).same(formBoolean)) return value;
    const zero = integer(link.tree, 0);
    return binary(link.tree, operatorNotEqual, value, zero);
}

// cell.value = value, or Atomics.store(cell, 0, value)
export function storeAtomic(link: mut<Link>, layout: Layout, type: TypeId, cell: ExpressionId, value: ExpressionId): ExpressionId {
    if (!layout.threads.at(type).same(wayAcross)) {
        const place = member(link.tree, cell, "value");
        return link.tree.expressions.add(new Assign(place, value));
    }
    let inputs = new IdList<Expression>();
    inputs.append(cell);
    inputs.append(integer(link.tree, 0));
    inputs.append(value);
    const target = link.tree.expressions.add(intrinsicAtomicsStore);
    return invoke(link.tree, target, inputs);
}

export function createMutex(link: mut<Link>, layout: Layout, type: TypeId, value: ExpressionId): ExpressionId {
    const way = layout.threads.at(type);
    if (!way.same(wayAcross)) {
        const made = invoke1(link, runtimeCreateMutex, value);
        return way.same(wayLocal) ? invoke1(link, runtimeKeepLocal, made) : made;
    }
    const payload = payloadOf(layout, type);
    const store = link.store(payload);
    let inputs = new IdList<Expression>();
    inputs.append(integer(link.tree, layout.memory.size(payload)));
    inputs.append(reference(link.tree, store));
    inputs.append(value);
    return link.invoke(runtimeCreateMutexAcross, inputs);
}

// lock(mutex, "Lock", site, start, end), or lockAcross(mutex, load, "Lock", site, start, end)
export function lock(frame: mut<Frame>, source: Source, id: OperationId, type: TypeId, mutex: ExpressionId): ExpressionId {
    const across = source.layout.threads.at(type).same(wayAcross);
    let inputs = new IdList<Expression>();
    inputs.append(mutex);
    if (across) {
        const load = frame.link.load(payloadOf(source.layout, type));
        inputs.append(reference(frame.link.tree, load));
    }
    frame.locate(inputs, faultSite(source, id, "Lock"));
    return frame.link.invoke(across ? runtimeLockAcross : runtimeLock, inputs);
}

// The end of a guard. In shared memory it writes the value back.
export function unlock(link: mut<Link>, layout: Layout, type: TypeId, guard: ExpressionId): ExpressionId {
    if (!layout.threads.at(type).same(wayAcross)) return invoke1(link, runtimeUnlock, guard);
    const store = link.store(payloadOf(layout, type));
    let inputs = new IdList<Expression>();
    inputs.append(guard);
    inputs.append(reference(link.tree, store));
    return link.invoke(runtimeUnlockAcross, inputs);
}

// The value inside a `Mutex` that is released itself.
export function locked(link: mut<Link>, layout: Layout, type: TypeId, mutex: ExpressionId): ExpressionId {
    if (!layout.threads.at(type).same(wayAcross)) return member(link.tree, mutex, "value");
    const load = link.load(payloadOf(layout, type));
    let inputs = new IdList<Expression>();
    inputs.append(member(link.tree, mutex, "data"));
    inputs.append(integer(link.tree, 0));
    const callee = reference(link.tree, load);
    return invoke(link.tree, callee, inputs);
}
