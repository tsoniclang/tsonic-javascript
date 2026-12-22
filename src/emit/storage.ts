import { Id } from "@base/id";
import type { SlotId } from "@core/slot";
import type { mut, uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import type { Expression } from "../tree/expression.js";
import type { ExpressionId } from "./expression.js";

// Where the slots of one body are. Every expression here can be used more than once.
export class Storage {
    // One more than the position of an expression, or zero.
    private homes: Marks;
    private keys: Marks;
    private boxes: Marks;

    constructor(slots: uint32) {
        this.homes = new Marks(slots);
        this.keys = new Marks(slots);
        this.boxes = new Marks(slots);
    }

    // For a value the variable, or the element of the array that holds it. For a loan its referent, or the base of the address.
    place(this: mut<Storage>, slot: SlotId, home: ExpressionId): void { this.homes.set(slot.position, home.position + 1); }
    setKey(this: mut<Storage>, slot: SlotId, key: ExpressionId): void { this.keys.set(slot.position, key.position + 1); }

    // The array with one element that holds the slot.
    setBox(this: mut<Storage>, slot: SlotId, box: ExpressionId): void { this.boxes.set(slot.position, box.position + 1); }

    has(slot: SlotId): boolean { return this.homes.at(slot.position) !== 0; }
    home(slot: SlotId): ExpressionId { return this.known(this.homes, slot); }
    key(slot: SlotId): ExpressionId { return this.known(this.keys, slot); }

    box(slot: SlotId): ExpressionId { return this.known(this.boxes, slot); }

    private known(table: Marks, slot: SlotId): ExpressionId {
        const position = table.at(slot.position);
        if (position === 0) throw new Error("The slot has no storage yet");
        return new Id<Expression>(position - 1);
    }
}
