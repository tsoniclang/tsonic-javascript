import type { Id } from "@base/id";
import { type Uint32Vector, zeros } from "@base/uint32-vector";
import type { ClosureId, InstanceId } from "@core/key";
import type { PlaceId } from "@core/place";
import type { SlotId } from "@core/slot";
import type { Field } from "@core/layout";
import { appendRow, createList, type List, rowAt } from "@platform/list";
import type { Program } from "@program/program";
import type { TypeId } from "@types/type-rows";
import { move, type uint32 } from "@platform/core";
import type { BodyList } from "@program/body-list";
import { PlaceLoans } from "./loan-place.js";
import { LoanScan } from "./loan-scan.js";
import type { Shapes } from "./shape.js";

// The answers about loans for change. A node is a storage that can hold one.
export class Loans {
    private readonly scan: LoanScan;
    private readonly boxes: Uint32Vector;
    // By body.
    private readonly names: List<PlaceLoans>;

    constructor(program: Program, shapes: Shapes, bodies: BodyList) {
        let names = createList<PlaceLoans>();
        for (let body: uint32 = 0; body < bodies.count; body += 1) {
            appendRow(names, new PlaceLoans(bodies.code(program, body).body.rows));
        }
        let scan = new LoanScan(program, bodies);
        scan.read(program, shapes, bodies, names);
        scan.graph.solve();
        let boxes = zeros(scan.nodes.slots.count);
        for (let position: uint32 = 0; position < scan.lentSlots.count(); position += 1) {
            if (scan.graph.needs.at(scan.lentTo.at(position)) !== 0) boxes.replace(scan.lentSlots.at(position), 1);
        }
        this.scan = move(scan);
        this.boxes = move(boxes);
        this.names = move(names);
    }

    // The place that the loan in the slot only names, or null.
    named(body: uint32, slot: SlotId): PlaceId | null { return rowAt(this.names, body).at(slot); }

    slot(body: uint32, slot: SlotId): uint32 { return this.scan.nodes.slots.at(body, slot); }

    result(program: Program, bodies: BodyList, body: uint32): uint32 { return this.scan.nodes.slots.result(program, bodies, body); }

    field(field: Id<Field>): uint32 { return this.scan.nodes.field(field); }

    // The inputs of a function, of a function type and of a function in an interface. What code outside the program defines is one node.
    input(program: Program, bodies: BodyList, id: InstanceId, position: uint32): uint32 {
        return this.scan.nodes.slots.listed(program, bodies, bodies.instance(id), false, position);
    }
    capture(program: Program, bodies: BodyList, id: ClosureId, position: uint32): uint32 {
        return this.scan.nodes.slots.listed(program, bodies, bodies.closure(id), true, position);
    }
    functionInput(type: TypeId, position: uint32): uint32 { return this.scan.nodes.functionInput(type, position); }
    functionResult(program: Program, type: TypeId): uint32 { return this.scan.nodes.functionResult(program, type); }
    outside(): uint32 { return this.scan.nodes.outside; }

    // The result follows the inputs. Null if no class is seen through the interface.
    member(type: TypeId, member: uint32, position: uint32): uint32 | null {
        const first = this.scan.nodes.member(type, member);
        return first === null ? null : first + position;
    }

    // The loan inside a value of an interface. Null if no class is seen through it.
    view(type: TypeId): uint32 | null {
        const node = this.scan.nodes.view(type);
        return node === 0 ? null : node;
    }

    // Whether the loan is a base and a key. Otherwise it is the object itself.
    addressed(node: uint32): boolean { return this.scan.graph.needs.at(node) !== 0; }

    // The key if it is always the same, and null if it is passed with the base.
    key(node: uint32): string | null { return this.scan.keys.name(this.scan.graph.keys.at(node)); }

    // Whether a closure replaces the whole referent of the loan in this capture, so that it assigns the place itself.
    replaced(node: uint32): boolean { return this.scan.graph.assigned.at(node) !== 0; }

    // Whether an array with one element holds the slot.
    boxed(body: uint32, slot: SlotId): boolean { return this.boxes.at(this.slot(body, slot)) !== 0; }
}
