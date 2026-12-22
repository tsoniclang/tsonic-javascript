import type { Id } from "@base/id";
import { IdList } from "@base/id-list";
import type { InterfaceBuild } from "@core/build";
import type { DeliveryId } from "@core/key";
import type { Slot } from "@core/slot";
import type { Program } from "@program/program";
import type { TypeId } from "@types/type-rows";
import { is, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import type { Layout } from "../layout/layout.js";
import { releaseName } from "../layout/view.js";
import { concat, decimal } from "../platform/format.js";
import { type Expression, FieldValue } from "../tree/expression.js";
import { ConstantItem } from "../tree/module.js";
import type { Tree } from "../tree/tree.js";
import { type ExpressionId, integer, list, member, nothing, object, reference } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Link } from "./link.js";
import { Address, content, handed, incoming, Stored } from "./place.js";
import type { Source } from "./source.js";

// Whether the functions behind the interface need an address of the value inside.
function based(layout: Layout, seen: TypeId): boolean {
    const node = layout.loans.view(seen);
    return node !== null && layout.loans.addressed(node);
}

// The address of the value inside an interface value.
function inside(tree: mut<Tree>, layout: Layout, seen: TypeId, view: ExpressionId): Address {
    const node = layout.loans.view(seen);
    if (node === null) throw new Error("No class is seen through the interface");
    const base = member(tree, view, "value");
    const known = layout.loans.key(node);
    return new Address(base, known === null ? member(tree, view, "key") : null, known);
}

// The object of the class in an interface value.
export function viewed(tree: mut<Tree>, layout: Layout, seen: TypeId, view: ExpressionId): ExpressionId {
    if (!based(layout, seen)) return member(tree, view, "value");
    const address = inside(tree, layout, seen, view);
    return content(tree, address);
}

// The receiver of a function in the table. `node` is null if the interface has no value.
export function receiver(tree: mut<Tree>, layout: Layout, seen: TypeId, view: ExpressionId, node: uint32 | null): Stored {
    if (node === null || !based(layout, seen)) return new Stored(member(tree, view, "value"), null);
    const address = inside(tree, layout, seen, view);
    return handed(tree, layout.loans, address, node);
}

export function memberName(layout: Layout, seen: TypeId, position: uint32): string {
    return layout.views.name(seen, position) ?? concat("member_", decimal(position));
}

function field(tree: mut<Tree>, fields: mut<IdList<FieldValue>>, name: string, value: ExpressionId): void {
    fields.append(tree.fields.add(new FieldValue(name, value)));
}

function tableName(program: Program, id: DeliveryId): string {
    const shown = program.rows.classLayout(program.rows.deliveries.at(id).concrete);
    return shown === null ? "table" : concat(shown.name, "_table");
}

export function buildView(frame: mut<Frame>, source: Source, operation: InterfaceBuild): ExpressionId {
    const seen = source.slot(operation.result).type;
    const node = source.layout.loans.view(seen);
    const value = incoming(frame, source, operation.value, node);
    const from = operation.value;
    const loan = is<Id<Slot>>(from) && source.slot(from).content.mutable();
    if (source.addressed(operation.result)) throw new Error("A loan of a class cannot be replaced through an interface");
    const table = frame.link.table(operation.delivery, tableName(source.program, operation.delivery));
    let fields = new IdList<FieldValue>();
    if (node !== null && !loan && based(source.layout, seen)) {
        let items = new IdList<Expression>();
        items.append(value.value);
        const box = list(frame.link.tree, items);
        field(frame.link.tree, fields, "value", box);
        if (source.layout.loans.key(node) === null) {
            const zero = integer(frame.link.tree, 0);
            field(frame.link.tree, fields, "key", zero);
        }
    } else {
        field(frame.link.tree, fields, "value", value.value);
        const key = value.key;
        if (key !== null) field(frame.link.tree, fields, "key", key);
    }
    const functions = reference(frame.link.tree, table);
    field(frame.link.tree, fields, "table", functions);
    return object(frame.link.tree, fields);
}

// The function that releases a value of the class, or `null`.
function releaser(link: mut<Link>, layout: Layout, type: TypeId): ExpressionId {
    if (!layout.releasing.has(type)) return nothing(link.tree);
    const binding = link.release(type);
    return reference(link.tree, binding);
}

export function writeTable(link: mut<Link>, program: Program, layout: Layout, id: DeliveryId): void {
    const row = program.rows.deliveries.at(id);
    let fields = new IdList<FieldValue>();
    for (let position: uint32 = 0; position < row.functions.count; position += 1) {
        const binding = link.instance(program, program.rows.pool.at(row.functions, position));
        const callee = reference(link.tree, binding);
        const name = memberName(layout, row.seen, position);
        field(link.tree, fields, name, callee);
    }
    const release = releaser(link, layout, row.concrete);
    field(link.tree, fields, releaseName, release);
    const value = object(link.tree, fields);
    const binding = link.table(id, tableName(program, id));
    link.item(new ConstantItem(binding, value));
}
