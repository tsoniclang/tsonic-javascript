import type { Id } from "@base/identity/id";
import { IdList } from "@base/identity/list";
import type { InterfaceBuild } from "@core/operations/build";
import type { DeliveryId } from "@core/storage/key";
import type { Slot } from "@core/storage/slot";
import type { Program } from "@program/rows/program";
import type { TypeId } from "@types/rows/type-rows";
import { Error, is, type mut, type uint32 } from "@platform/core";
import type { Layout } from "../../layout/layout.js";
import { keyName, valueName } from "../../layout/model/view.js";
import { concat, decimal } from "../../platform/format.js";
import type { Expression } from "../../tree/expression.js";
import type { Tree } from "../../tree/tree.js";
import { create, type ExpressionId, integer, list, member, reference } from "../frame/expression.js";
import type { Frame } from "../frame/frame.js";
import { Address, content, handed, incoming, Stored } from "./place.js";
import type { Source } from "../frame/source.js";

// Whether the functions behind the interface need an address of the value inside.
function based(layout: Layout, seen: TypeId): boolean {
    const node = layout.loans.view(seen);
    return node !== null && layout.loans.addressed(node);
}

// The address of the value inside an interface value.
function inside(tree: mut<Tree>, layout: Layout, seen: TypeId, view: ExpressionId): Address {
    const node = layout.loans.view(seen);
    if (node === null) throw new Error("No class is seen through the interface");
    const base = member(tree, view, valueName);
    const known = layout.loans.key(node);
    return new Address(base, known === null ? member(tree, view, keyName) : null, known);
}

// The object of the class in an interface value.
export function viewed(tree: mut<Tree>, layout: Layout, seen: TypeId, view: ExpressionId): ExpressionId {
    if (!based(layout, seen)) return member(tree, view, valueName);
    const address = inside(tree, layout, seen, view);
    return content(tree, address);
}

// The receiver of a function in the table. `node` is null if the interface has no value.
export function receiver(tree: mut<Tree>, layout: Layout, seen: TypeId, view: ExpressionId, node: uint32 | null): Stored {
    if (node === null || !based(layout, seen)) return new Stored(member(tree, view, valueName), null);
    const address = inside(tree, layout, seen, view);
    return handed(tree, layout.loans, address, node);
}

export function memberName(layout: Layout, seen: TypeId, position: uint32): string {
    return layout.views.name(seen, position) ?? concat("member_", decimal(position));
}

export function viewName(program: Program, id: DeliveryId): string {
    const shown = program.rows.classLayout(program.rows.deliveries.at(id).concrete);
    return shown === null ? "view" : concat(shown.name, "_view");
}

// Whether every value of the interface has a key.
export function keyed(layout: Layout, seen: TypeId): boolean {
    const node = layout.loans.view(seen);
    return node !== null && layout.loans.addressed(node) && layout.loans.key(node) === null;
}

export function buildView(frame: mut<Frame>, source: Source, operation: InterfaceBuild): ExpressionId {
    const seen = source.slot(operation.result).type;
    const node = source.layout.loans.view(seen);
    const value = incoming(frame, source, operation.value, node);
    const from = operation.value;
    const loan = is<Id<Slot>>(from) && source.slot(from).content.mutable();
    if (source.addressed(operation.result)) throw new Error("A loan of a class cannot be replaced through an interface");
    const target = frame.link.view(operation.delivery, viewName(source.program, operation.delivery));
    const callee = reference(frame.link.tree, target);
    let inputs = new IdList<Expression>();
    if (!loan && based(source.layout, seen)) {
        let items = new IdList<Expression>();
        items.append(value.value);
        const box = list(frame.link.tree, items);
        inputs.append(box);
        const zero = keyed(source.layout, seen) ? integer(frame.link.tree, 0) : null;
        if (zero !== null) inputs.append(zero);
    } else {
        inputs.append(value.value);
        const key = value.key;
        if (key !== null) inputs.append(key);
    }
    return create(frame.link.tree, callee, inputs);
}
