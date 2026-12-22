import type { SlotId } from "@core/slot";
import { IdList } from "@base/id-list";
import type { mut } from "tsonic/core";
import { concat } from "../platform/format.js";
import { Binding } from "../tree/binding.js";
import { ArrayBuild, Assign, Element, type Expression } from "../tree/expression.js";
import { keywordEmpty } from "../tree/literal.js";
import { Constant, Evaluate, Variable } from "../tree/statement.js";
import { type ExpressionId, integer, reference } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Homes } from "./homes.js";
import { Stored } from "./place.js";
import type { Source } from "./source.js";

export function keyName(name: string | null): string | null { return name === null ? null : concat(name, "_key"); }

// A constant with an array of one element that holds the value.
export function boxed(frame: mut<Frame>, name: string | null, value: ExpressionId): ExpressionId {
    let items = new IdList<Expression>();
    items.append(value);
    const run = frame.link.tree.expressions.run(items);
    const array = frame.link.tree.expressions.add(new ArrayBuild(run));
    const binding = frame.link.tree.bindings.add(new Binding(name));
    frame.statement(new Constant(binding, array));
    frame.settle(binding);
    return reference(frame.link.tree, binding);
}

// The array in which the slot is kept.
function box(frame: mut<Frame>, slot: SlotId, name: string | null, value: ExpressionId): void {
    const known = boxed(frame, name, value);
    frame.storage.setBox(slot, known);
    const zero = integer(frame.link.tree, 0);
    const home = frame.link.tree.expressions.add(new Element(known, zero));
    frame.storage.place(slot, home);
}

// Makes a value that has a name already the storage of a slot.
export function hold(frame: mut<Frame>, source: Source, slot: SlotId, value: ExpressionId): void {
    if (source.boxed(slot)) box(frame, slot, source.slot(slot).name, value);
    else frame.storage.place(slot, value);
}

function constant(frame: mut<Frame>, name: string | null, value: ExpressionId): ExpressionId {
    const binding = frame.link.tree.bindings.add(new Binding(name));
    frame.statement(new Constant(binding, value));
    frame.settle(binding);
    return reference(frame.link.tree, binding);
}

function variable(frame: mut<Frame>, name: string | null): ExpressionId {
    const binding = frame.link.tree.bindings.add(new Binding(name));
    frame.statement(new Variable(binding, null));
    return reference(frame.link.tree, binding);
}

// Declares a slot whose first write is not here.
export function declare(frame: mut<Frame>, source: Source, slot: SlotId): void {
    const name = source.slot(slot).name;
    if (source.boxed(slot)) {
        const empty = frame.link.tree.expressions.add(keywordEmpty);
        box(frame, slot, name, empty);
        return;
    }
    const home = variable(frame, name);
    frame.storage.place(slot, home);
    if (!source.keyed(slot)) return;
    const key = variable(frame, keyName(name));
    frame.storage.setKey(slot, key);
}

// The only write of a slot, where the slot is declared.
function define(frame: mut<Frame>, source: Source, slot: SlotId, value: Stored): void {
    const name = source.slot(slot).name;
    if (source.boxed(slot)) {
        box(frame, slot, name, value.value);
        return;
    }
    const home = constant(frame, name, value.value);
    frame.storage.place(slot, home);
    const key = value.key;
    if (key === null) return;
    const second = constant(frame, keyName(name), key);
    frame.storage.setKey(slot, second);
}

export function assign(frame: mut<Frame>, target: ExpressionId, value: ExpressionId): void {
    const row = frame.link.tree.expressions.add(new Assign(target, value));
    frame.statement(new Evaluate(row));
}

// Gives the value of an operation to the slot of its result.
export function give(frame: mut<Frame>, source: Source, homes: Homes, slot: SlotId, value: Stored): void {
    const key = value.key;
    if (source.nested(slot) || homes.returned(slot)) {
        frame.push(value.value);
        if (key !== null) frame.push(key);
        return;
    }
    if (!homes.read(slot)) {
        if (!frame.stable(value.value)) frame.statement(new Evaluate(value.value));
        return;
    }
    const home = homes.at(slot);
    if (home !== null && home.constant) {
        define(frame, source, slot, value);
        return;
    }
    const target = frame.storage.home(slot);
    assign(frame, target, value.value);
    if (key === null) return;
    const second = frame.storage.key(slot);
    assign(frame, second, key);
}
