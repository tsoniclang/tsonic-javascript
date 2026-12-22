import { Id } from "@base/id";
import type { BodyRows } from "@core/body";
import { ClosureBuild } from "@core/build";
import { Inputs, resultOf } from "@core/inputs";
import type { OperationRow } from "@core/operation";
import type { Place, PlaceId } from "@core/place";
import { type Slot, type SlotId, SlotUse, temporarySlot } from "@core/slot";
import { Borrow, Write } from "@core/transfer";
import { is, type mut, type uint32 } from "tsonic/core";
import { Marks } from "./graph.js";

export function temporary(rows: BodyRows, id: SlotId): boolean {
    const role = rows.slots.at(id).role;
    return is<SlotUse>(role) && role.same(temporarySlot);
}

// The loans of a body that no operation takes. Such a loan only names the place that was borrowed.
export class PlaceLoans {
    // One more than the borrowed place, or zero.
    private places: Marks;

    constructor(rows: BodyRows) {
        const count = rows.slots.count();
        this.places = new Marks(count);
        let writes = new Marks(count);
        let taken = new Marks(count);
        let inputs = new Inputs();
        for (let position: uint32 = 0; position < rows.operations.count(); position += 1) {
            const operation = rows.operations.at(new Id<OperationRow>(position)).operation;
            inputs.read(rows, operation);
            for (let input: uint32 = 0; input < inputs.count(); input += 1) {
                const read = inputs.at(input);
                if (read.taken) taken.set(read.slot.position, 1);
            }
            const result = resultOf(operation);
            if (result !== null) add(writes, result);
            if (is<Write>(operation)) {
                const root = wholeSlot(rows.places.at(operation.place));
                if (root !== null) add(writes, root);
            } else if (is<Borrow>(operation) && operation.access.mutable()) {
                if (temporary(rows, operation.result)) this.places.set(operation.result.position, operation.place.position + 1);
                // Another loan is made from this one.
                passOn(rows, operation.place, taken);
            } else if (is<ClosureBuild>(operation)) {
                for (let capture: uint32 = 0; capture < operation.captures.count; capture += 1) {
                    passOn(rows, rows.captures.at(rows.pool.at(operation.captures, capture)).source, taken);
                }
            }
        }
        for (let slot: uint32 = 0; slot < count; slot += 1) if (writes.at(slot) !== 1 || taken.at(slot) !== 0) this.places.set(slot, 0);
    }

    // The place that the loan in the slot names, or null if the slot is something else.
    at(slot: SlotId): PlaceId | null {
        const place = this.places.at(slot.position);
        return place === 0 ? null : new Id<Place>(place - 1);
    }
}

function add(writes: mut<Marks>, slot: SlotId): void {
    const count = writes.at(slot.position) + 1;
    writes.set(slot.position, count);
}

function passOn(rows: BodyRows, id: PlaceId, taken: mut<Marks>): void {
    const root = rows.places.at(id).root;
    if (is<Id<Slot>>(root)) taken.set(root.position, 1);
}

function wholeSlot(place: Place): SlotId | null {
    const root = place.root;
    return is<Id<Slot>>(root) && place.steps.count === 0 ? root : null;
}
