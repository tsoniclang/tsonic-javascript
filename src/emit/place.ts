import { Id } from "@base/id";
import type { TypeId } from "@types/type-rows";
import type { Constant } from "@core/constant";
import { ArmStep, ElementStep, FieldStep, type Operand, type Place, type PlaceId, type Step, type Taken, TargetStep } from "@core/place";
import type { Slot, SlotId } from "@core/slot";
import type { Field } from "@program/layout";
import { type ImplicitlyCopyable, is, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { fieldAt, stepAt, storageDepth, typeAfter } from "../layout/place.js";
import { concat, decimal } from "../platform/format.js";
import { Element } from "../tree/expression.js";
import type { Tree } from "../tree/tree.js";
import { simple } from "./constant.js";
import { type ExpressionId, integer, member, text } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Source } from "./source.js";

// `base[key]` is the storage. The key is null if the loan graph knows it, because then it is not passed.
export class Address implements ImplicitlyCopyable {
    readonly base: ExpressionId;
    readonly key: ExpressionId | null;
    readonly known: string | null;

    constructor(base: ExpressionId, key: ExpressionId | null, known: string | null) {
        this.base = base;
        this.key = key;
        this.known = known;
    }
}

// A place after some of its steps, and the object that the last step was read from.
class Reached implements ImplicitlyCopyable {
    readonly value: ExpressionId;
    readonly holder: ExpressionId;

    constructor(value: ExpressionId, holder: ExpressionId) {
        this.value = value;
        this.holder = holder;
    }
}

// The storage of an address. The key 0 belongs to a slot that is kept in an array.
export function content(tree: mut<Tree>, address: Address): ExpressionId {
    const key = address.key;
    if (key !== null) return tree.expressions.add(new Element(address.base, key));
    const known = address.known;
    if (known === null) throw new Error("The address has no key");
    if (known !== "0") return member(tree, address.base, known);
    const zero = integer(tree, 0);
    return tree.expressions.add(new Element(address.base, zero));
}

// The key as a value that can be passed.
export function passedKey(tree: mut<Tree>, address: Address): ExpressionId {
    const key = address.key;
    if (key !== null) return key;
    const known = address.known;
    if (known === null) throw new Error("The address has no key");
    return known === "0" ? integer(tree, 0) : text(tree, known);
}

export function fieldRow(source: Source, type: TypeId, position: uint32): Field {
    return source.program.rows.fields.at(fieldAt(source.program, source.layout.shapes, type, position));
}

// The name of the second field of a loan with an address.
export function keyField(source: Source, type: TypeId, position: uint32): string {
    const wanted = concat(fieldRow(source, type, position).name, "_key");
    let name = wanted;
    for (let number: uint32 = 1; written(source, type, name); number += 1) name = concat(wanted, decimal(number));
    return name;
}

function written(source: Source, type: TypeId, name: string): boolean {
    const layout = source.program.rows.classLayout(type);
    if (layout === null) throw new Error("Expected a class");
    for (let position: uint32 = 0; position < layout.fields.count; position += 1) {
        if (fieldRow(source, type, position).name === name) return true;
    }
    return false;
}

// The variable of a slot, or the expression of a nested temporary.
export function slotValue(frame: mut<Frame>, source: Source, slot: SlotId): ExpressionId {
    return source.nested(slot) ? frame.next() : frame.storage.home(slot);
}

// The base and the key that a slot holds.
export function slotAddress(frame: mut<Frame>, source: Source, slot: SlotId): Address {
    const base = slotValue(frame, source, slot);
    const known = source.layout.loans.key(source.node(slot));
    if (known !== null) return new Address(base, null, known);
    return new Address(base, source.nested(slot) ? frame.next() : frame.storage.key(slot), null);
}

export function taken(frame: mut<Frame>, source: Source, value: Taken): ExpressionId {
    return is<Id<Slot>>(value) ? slotValue(frame, source, value) : simple(frame.link.tree, source.program, value);
}

export function operand(frame: mut<Frame>, source: Source, value: Operand): ExpressionId {
    return is<Id<Constant>>(value) ? simple(frame.link.tree, source.program, value) : placeValue(frame, source, value);
}

function typeBefore(source: Source, place: Place, position: uint32): TypeId {
    return typeAfter(source.code.body.rows, place, position, source.rootType(place));
}

function rootReached(frame: mut<Frame>, source: Source, place: Place): Reached {
    const root = place.root;
    if (!is<Id<Slot>>(root)) {
        const constant = frame.link.constant(source.program, root);
        return new Reached(constant, constant);
    }
    // The key of the slot is read by the step that follows the loan.
    const value = slotValue(frame, source, root);
    return new Reached(value, value);
}

function walk(frame: mut<Frame>, source: Source, place: Place, count: uint32): Reached {
    let reached = rootReached(frame, source, place);
    for (let position: uint32 = 0; position < count; position += 1) {
        const step = stepAt(source.code.body.rows, place, position);
        const value = is<TargetStep>(step) ? referent(frame, source, place, position, reached) : follow(frame, source, step, typeBefore(source, place, position), reached.value);
        reached = new Reached(value, reached.value);
    }
    return reached;
}

function follow(frame: mut<Frame>, source: Source, step: Step, type: TypeId, object: ExpressionId): ExpressionId {
    if (is<FieldStep>(step)) return member(frame.link.tree, object, fieldRow(source, type, step.position).name);
    if (is<ElementStep>(step)) {
        const index = taken(frame, source, step.index);
        return frame.link.tree.expressions.add(new Element(object, index));
    }
    if (is<ArmStep>(step) && !source.layout.shapes.tagged(type)) return object;
    return member(frame.link.tree, object, "value");
}

// What the loan at this position refers to.
function referent(frame: mut<Frame>, source: Source, place: Place, position: uint32, reached: Reached): ExpressionId {
    const address = held(frame, source, place, position, reached);
    return address === null ? reached.value : content(frame.link.tree, address);
}

// The address that a slot or a field holds, or null if the loan is the object itself.
function held(frame: mut<Frame>, source: Source, place: Place, position: uint32, reached: Reached): Address | null {
    const root = place.root;
    if (position === 0) {
        if (!is<Id<Slot>>(root) || !source.addressed(root)) return null;
        const known = source.layout.loans.key(source.node(root));
        if (known !== null) return new Address(reached.value, null, known);
        return new Address(reached.value, source.nested(root) ? frame.next() : frame.storage.key(root), null);
    }
    const step = stepAt(source.code.body.rows, place, position - 1);
    if (!is<FieldStep>(step)) throw new Error("Only a slot or a field holds a loan");
    const type = typeBefore(source, place, position - 1);
    const node = source.layout.loans.field(fieldAt(source.program, source.layout.shapes, type, step.position));
    if (!fieldRow(source, type, step.position).content.mutable() || !source.layout.loans.addressed(node)) return null;
    const known = source.layout.loans.key(node);
    if (known !== null) return new Address(reached.value, null, known);
    return new Address(reached.value, member(frame.link.tree, reached.holder, keyField(source, type, step.position)), null);
}

// What a storage holds. A loan with a key that is passed has two parts.
export class Stored implements ImplicitlyCopyable {
    readonly value: ExpressionId;
    readonly key: ExpressionId | null;

    constructor(value: ExpressionId, key: ExpressionId | null) {
        this.value = value;
        this.key = key;
    }
}

// The storage itself, also if it holds a loan. Both parts can be the target of an assignment.
export function stored(frame: mut<Frame>, source: Source, id: PlaceId): Stored {
    const place = source.place(id);
    const count = place.steps.count;
    const reached = walk(frame, source, place, count);
    if (count !== 0 && !is<FieldStep>(stepAt(source.code.body.rows, place, count - 1))) return new Stored(reached.value, null);
    const address = held(frame, source, place, count, reached);
    return new Stored(reached.value, address === null ? null : address.key);
}

// Whether the place goes through a field that holds a loan with a key. Then the object of the field is needed twice.
export function keyedField(source: Source, id: PlaceId): boolean {
    const place = source.place(id);
    for (let position: uint32 = 0; position < place.steps.count; position += 1) {
        const step = stepAt(source.code.body.rows, place, position);
        if (!is<FieldStep>(step)) continue;
        const type = typeBefore(source, place, position);
        const node = source.layout.loans.field(fieldAt(source.program, source.layout.shapes, type, step.position));
        if (fieldRow(source, type, step.position).content.mutable() && source.layout.loans.addressed(node) && source.layout.loans.key(node) === null) return true;
    }
    return false;
}

// What the place holds. The same expression is the target of an assignment.
export function placeValue(frame: mut<Frame>, source: Source, id: PlaceId): ExpressionId {
    const place = source.place(id);
    return walk(frame, source, place, place.steps.count).value;
}

// Where the place is. Two loans of it have the same address.
export function placeAddress(frame: mut<Frame>, source: Source, id: PlaceId): Address {
    const place = source.place(id);
    const depth = storageDepth(source.code.body.rows, source.layout.shapes, place, source.rootType(place));
    if (depth === 0) {
        const root = place.root;
        if (!is<Id<Slot>>(root)) throw new Error("A constant cannot be changed");
        return new Address(frame.storage.box(root), null, "0");
    }
    const reached = walk(frame, source, place, depth - 1);
    const step = stepAt(source.code.body.rows, place, depth - 1);
    if (is<TargetStep>(step)) {
        const address = held(frame, source, place, depth - 1, reached);
        if (address === null) throw new Error("The loan has no address");
        return address;
    }
    if (is<ElementStep>(step)) return new Address(reached.value, taken(frame, source, step.index), null);
    if (!is<FieldStep>(step)) return new Address(reached.value, null, "value");
    return new Address(reached.value, null, fieldRow(source, typeBefore(source, place, depth - 1), step.position).name);
}
