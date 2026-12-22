import type { Id } from "@base/id";
import type { SlotId } from "@core/slot";
import type { Field } from "@program/layout";
import type { Program } from "@program/program";
import { move, type uint32 } from "tsonic/core";
import type { Bodies } from "./bodies.js";
import { Marks } from "./graph.js";
import { LoanScan } from "./loan-scan.js";
import type { Shapes } from "./shape.js";

// The answers about loans for change. A node is a storage that can hold one.
export class Loans {
    private readonly scan: LoanScan;
    private readonly boxes: Marks;

    constructor(program: Program, shapes: Shapes, bodies: Bodies) {
        let scan = new LoanScan(program, bodies);
        scan.read(program, shapes, bodies);
        scan.graph.solve();
        let boxes = new Marks(scan.nodes.slots.count);
        for (let position: uint32 = 0; position < scan.lentSlots.count(); position += 1) {
            if (scan.graph.needs.at(scan.lentTo.at(position)) !== 0) boxes.set(scan.lentSlots.at(position), 1);
        }
        this.scan = move(scan);
        this.boxes = move(boxes);
    }

    slot(body: uint32, slot: SlotId): uint32 { return this.scan.nodes.slots.at(body, slot); }

    field(field: Id<Field>): uint32 { return this.scan.nodes.field(field); }

    // Whether the loan is a base and a key. Otherwise it is the object itself.
    addressed(node: uint32): boolean { return this.scan.graph.needs.at(node) !== 0; }

    // The key if it is always the same, and null if it is passed with the base.
    key(node: uint32): string | null { return this.scan.keys.name(this.scan.graph.keys.at(node)); }

    // Whether an array with one element holds the slot.
    boxed(body: uint32, slot: SlotId): boolean { return this.boxes.at(this.slot(body, slot)) !== 0; }
}
