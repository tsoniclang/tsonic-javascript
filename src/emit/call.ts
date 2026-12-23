import type { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { BuiltInTarget, type Call, SlotTarget, type Target, ValueTarget } from "@core/call";
import { CallableConstant } from "@core/constant";
import type { ExternalKey, InstanceId, InstanceKey } from "@core/key";
import type { OperationId } from "@core/operation";
import type { Taken } from "@core/place";
import type { Slot } from "@core/slot";
import { type BuiltIn, builtAtomic, builtError, builtErrorText, builtLoad, builtLock, builtMap, builtMatch, builtMutex,
    builtSet, builtShared, builtStore, builtUpgrade, builtWeaken, familyList, familyMap, familyText } from "@types/operations";
import type { TypeId } from "@types/type-rows";
import { type borrow, Error, is, type mut, type uint32 } from "@platform/core";
import type { Loans } from "../layout/loan.js";
import { formBoolean, MapShape, NumberShape, ResourceShape } from "../layout/shape.js";
import { runtimeCreateAtomic, runtimeCreateMutex, runtimeLock } from "../runtime/catalog.js";
import type { Expression } from "../tree/expression.js";
import { intrinsicAtomicsLoad, intrinsicAtomicsStore, intrinsicError, intrinsicUint8Array } from "../tree/intrinsic.js";
import { operatorNotEqual } from "../tree/operator.js";
import { packed } from "./array.js";
import { binary, create1, type ExpressionId, integer, invoke, member, reference } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Homes } from "./homes.js";
import { listCall, reusesList } from "./list.js";
import { mapCall, newMap } from "./map.js";
import { patternCall } from "./pattern.js";
import { Address, content, handed, incoming, slotAddress, Stored, taken } from "./place.js";
import { give } from "./result.js";
import { share, upgrade } from "./shared.js";
import { faultSite, type Source } from "./source.js";
import { reusesText, textCall } from "./text.js";
import { unknownCall } from "./unknown.js";
import { memberName, receiver } from "./view.js";

// Whether the operation uses a value that it takes more than once. Then all open expressions get names first.
export function reusesInput(operation: Call): boolean {
    const target = operation.target;
    if (is<BuiltInTarget>(target)) {
        // A position is looked for in the text that is searched.
        if (target.operation.same(builtMatch)) return operation.inputs.count === 3;
        return reusesList(target.operation) || reusesText(target.operation);
    }
    return is<SlotTarget>(target);
}

function inputAt(source: Source, operation: Call, position: uint32): Taken {
    return source.code.body.rows.taken.at(source.code.body.rows.pool.at(operation.inputs, position));
}

// The type of a function value, or of an interface value.
function typeOf(source: Source, value: Taken): TypeId {
    if (is<Id<Slot>>(value)) return source.slot(value).type;
    const constant = source.program.rows.constants.at(value);
    if (!is<CallableConstant>(constant)) throw new Error("Expected a function");
    return constant.type;
}

// The storage that gets the input, or null if no such function exists.
function inputNode(source: Source, operation: Call, position: uint32): uint32 | null {
    const target = operation.target;
    const loans: borrow<Loans> = source.layout.loans;
    if (is<Id<InstanceKey>>(target)) return loans.input(source.program, source.layout.bodies, target, position);
    if (is<Id<ExternalKey>>(target)) return loans.outside();
    if (is<ValueTarget>(target)) return loans.functionInput(typeOf(source, target.callee), position);
    if (!is<SlotTarget>(target)) return null;
    return loans.member(typeOf(source, inputAt(source, operation, 0)), target.position, position);
}

// The node of the loan for change that a function of the program returns, or null.
function instanceResult(source: Source, id: InstanceId): uint32 | null {
    if (!source.program.rows.instances.at(id).signature.content.mutable()) return null;
    return source.layout.loans.result(source.program, source.layout.bodies, source.layout.bodies.instance(id));
}

// The node of the loan for change that the call returns, or null.
function resultNode(source: Source, operation: Call): uint32 | null {
    const target = operation.target;
    if (is<Id<InstanceKey>>(target)) return instanceResult(source, target);
    if (is<Id<ExternalKey>>(target)) {
        return source.program.rows.externals.at(target).signature.content.mutable() ? source.layout.loans.outside() : null;
    }
    if (is<ValueTarget>(target)) {
        const type = typeOf(source, target.callee);
        if (!source.program.types.resultBinding(type).access.mutable()) return null;
        return source.layout.loans.functionResult(source.program, type);
    }
    if (!is<SlotTarget>(target)) return null;
    const seen = typeOf(source, inputAt(source, operation, 0));
    const known = source.layout.views.function(source.program, seen, target.position);
    if (known === null || !source.program.rows.instances.at(known).signature.content.mutable()) return null;
    return source.layout.loans.member(seen, target.position, operation.inputs.count);
}

function add(inputs: mut<IdList<Expression>>, value: Stored): void {
    inputs.append(value.value);
    const key = value.key;
    if (key !== null) inputs.append(key);
}

// What the call is made with: a function, an interface value or the receiver of an operation. It can be behind a loan with an
// address.
function behind(frame: mut<Frame>, source: Source, value: Taken): ExpressionId {
    if (!is<Id<Slot>>(value) || !source.addressed(value)) return taken(frame, source, value);
    const address = slotAddress(frame, source, value);
    return content(frame.link.tree, address);
}

// The function, before the inputs are read.
function callee(frame: mut<Frame>, source: Source, target: Target): ExpressionId {
    if (is<ValueTarget>(target)) return behind(frame, source, target.callee);
    if (is<Id<InstanceKey>>(target)) {
        const binding = frame.link.instance(source.program, target);
        return reference(frame.link.tree, binding);
    }
    if (!is<Id<ExternalKey>>(target)) throw new Error("An open call in a program");
    const binding = frame.link.external(source.program, target);
    return reference(frame.link.tree, binding);
}

// shape.draw, with shape.value as the first input
function method(frame: mut<Frame>, source: Source, operation: Call, target: SlotTarget, inputs: mut<IdList<Expression>>): ExpressionId {
    const view = inputAt(source, operation, 0);
    const seen = typeOf(source, view);
    const value = behind(frame, source, view);
    const node = source.layout.loans.member(seen, target.position, 0);
    const first = receiver(frame.link.tree, source.layout, seen, value, node);
    add(inputs, first);
    return member(frame.link.tree, value, memberName(source.layout, seen, target.position));
}

function invocation(frame: mut<Frame>, source: Source, operation: Call): ExpressionId {
    const target = operation.target;
    let inputs = new IdList<Expression>();
    const start: uint32 = is<SlotTarget>(target) ? 1 : 0;
    const called = is<SlotTarget>(target) ? method(frame, source, operation, target, inputs) : callee(frame, source, target);
    for (let position = start; position < operation.inputs.count; position += 1) {
        const value = incoming(frame, source, inputAt(source, operation, position), inputNode(source, operation, position));
        add(inputs, value);
    }
    const node = resultNode(source, operation);
    if (node !== null && source.layout.loans.addressed(node) && source.layout.loans.key(node) === null) {
        const keys = frame.keys();
        inputs.append(keys);
    }
    return invoke(frame.link.tree, called, inputs);
}

// The result as its slot takes it.
function returned(frame: mut<Frame>, source: Source, operation: Call, value: ExpressionId): Stored {
    const node = resultNode(source, operation);
    const slot = operation.result;
    if (node === null || slot === null || !source.layout.loans.addressed(node)) return new Stored(value, null);
    const known = source.layout.loans.key(node);
    const key = known === null ? frame.returnedKey() : null;
    return handed(frame.link.tree, source.layout.loans, new Address(value, key, known), source.node(slot));
}

function payloadOf(source: Source, type: TypeId): TypeId {
    const shape = source.layout.shapes.at(type);
    const payload = is<ResourceShape>(shape) ? shape.payload : null;
    if (payload === null) throw new Error("Expected a resource with a value");
    return payload;
}

// createAtomic(Int32Array, value). A boolean is a byte.
function createAtomic(frame: mut<Frame>, source: Source, type: TypeId, value: ExpressionId): ExpressionId {
    const shape = source.layout.shapes.at(payloadOf(source, type));
    let inputs = new IdList<Expression>();
    inputs.append(frame.link.tree.expressions.add(is<NumberShape>(shape) ? packed(shape.domain) : intrinsicUint8Array));
    inputs.append(value);
    return frame.link.invoke(runtimeCreateAtomic, inputs);
}

function createMutex(frame: mut<Frame>, source: Source, type: TypeId, value: ExpressionId): ExpressionId {
    const payload = payloadOf(source, type);
    const store = frame.link.store(payload);
    let inputs = new IdList<Expression>();
    inputs.append(integer(frame.link.tree, source.layout.memory.size(payload)));
    inputs.append(reference(frame.link.tree, store));
    inputs.append(value);
    return frame.link.invoke(runtimeCreateMutex, inputs);
}

// lock(mutex, load, "Lock", site, start, end)
function lock(frame: mut<Frame>, source: Source, id: OperationId, type: TypeId, mutex: ExpressionId): ExpressionId {
    const load = frame.link.load(payloadOf(source, type));
    let inputs = new IdList<Expression>();
    inputs.append(mutex);
    inputs.append(reference(frame.link.tree, load));
    frame.locate(inputs, faultSite(source, id, "Lock"));
    return frame.link.invoke(runtimeLock, inputs);
}

// Atomics.load(cell, 0), or Atomics.store(cell, 0, value)
function atomic(frame: mut<Frame>, source: Source, type: TypeId, inputs: mut<IdList<Expression>>): ExpressionId {
    const loads = inputs.count() === 1;
    const cell = inputs.at(0);
    let all = new IdList<Expression>();
    all.append(cell);
    all.append(integer(frame.link.tree, 0));
    if (!loads) all.append(inputs.at(1));
    const target = frame.link.tree.expressions.add(loads ? intrinsicAtomicsLoad : intrinsicAtomicsStore);
    const value = invoke(frame.link.tree, target, all);
    if (!loads || !source.layout.shapes.form(payloadOf(source, type)).same(formBoolean)) return value;
    const zero = integer(frame.link.tree, 0);
    return binary(frame.link.tree, operatorNotEqual, value, zero);
}

// The call of an operation of the language, or null if nothing is left to do.
function builtIn(frame: mut<Frame>, source: Source, id: OperationId, operation: Call, target: BuiltInTarget): ExpressionId | null {
    const wanted: BuiltIn = target.operation;
    if (wanted.same(builtMap) || wanted.same(builtSet)) return newMap(frame, source, target.type);
    let inputs = new IdList<Expression>();
    inputs.append(behind(frame, source, inputAt(source, operation, 0)));
    for (let position: uint32 = 1; position < operation.inputs.count; position += 1) {
        inputs.append(incoming(frame, source, inputAt(source, operation, position), null).value);
    }
    const first = inputs.at(0);
    if (wanted.family.same(familyMap) || is<MapShape>(source.layout.shapes.at(target.type))) return mapCall(frame, source, operation, target, inputs);
    if (wanted.family.same(familyList)) return listCall(frame, source, id, target, inputs);
    if (wanted.family.same(familyText)) return textCall(frame, source, id, target, inputs);
    if (wanted.same(builtShared)) return share(frame.link, source.layout, target.type, first);
    if (wanted.same(builtUpgrade)) return upgrade(frame.link, source.layout, target.type, first);
    if (wanted.same(builtAtomic)) return createAtomic(frame, source, target.type, first);
    if (wanted.same(builtMutex)) return createMutex(frame, source, target.type, first);
    if (wanted.same(builtError)) return create1(frame.link.tree, intrinsicError, first);
    if (wanted.same(builtErrorText)) return member(frame.link.tree, first, "message");
    if (wanted.same(builtWeaken)) return first;
    if (wanted.same(builtLoad) || wanted.same(builtStore)) return atomic(frame, source, target.type, inputs);
    if (wanted.same(builtLock)) return lock(frame, source, id, target.type, first);
    return unknownCall(frame, source, target, first) ?? patternCall(frame, source, id, target, inputs);
}

export function call(frame: mut<Frame>, source: Source, homes: Homes, id: OperationId, operation: Call): void {
    const target = operation.target;
    const value = is<BuiltInTarget>(target) ? builtIn(frame, source, id, operation, target) : invocation(frame, source, operation);
    if (value === null) return;
    const result = operation.result;
    if (result === null || !homes.read(result)) {
        frame.effect(value);
        return;
    }
    const stored = returned(frame, source, operation, value);
    give(frame, source, homes, result, stored);
}
