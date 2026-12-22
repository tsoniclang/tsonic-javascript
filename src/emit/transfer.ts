import { Id } from "@base/id";
import type { OperationId } from "@core/operation";
import type { Slot } from "@core/slot";
import { Borrow, Copy, Move, type Transfer, Write } from "@core/transfer";
import { is, type mut } from "tsonic/core";
import { Error } from "tsonic/resources";
import type { Frame } from "./frame.js";
import { copied } from "./helper.js";
import type { Homes } from "./homes.js";
import { held, incoming, keyedField, passedKey, placeAddress, placeValue, storageNode, Stored, stored } from "./place.js";
import { needed } from "./regions.js";
import { assign, give } from "./result.js";
import type { Source } from "./source.js";

// Whether an object that the operation takes is used twice.
export function reusesObject(source: Source, operation: Transfer): boolean {
    if (is<Move>(operation)) return keyedField(source, operation.place);
    if (is<Copy>(operation)) return keyedField(source, operation.place);
    return is<Borrow>(operation) ? keyedField(source, operation.place) : keyedField(source, operation.place);
}

function lend(frame: mut<Frame>, source: Source, operation: Borrow): Stored {
    if (!source.addressed(operation.result)) return new Stored(placeValue(frame, source, operation.place), null);
    const address = placeAddress(frame, source, operation.place);
    if (!source.keyed(operation.result)) return new Stored(address.base, null);
    const key = passedKey(frame.link.tree, address);
    return new Stored(address.base, key);
}

function write(frame: mut<Frame>, source: Source, homes: Homes, id: OperationId, operation: Write): void {
    const facts = source.code.facts.operations.at(id);
    if (needed(source.code, source.layout.releasing, facts.previous)) throw new Error("The release of a previous value is not written yet");
    const place = source.place(operation.place);
    const node = storageNode(source, operation.place);
    if (homes.literal(id)) {
        // `Complete` takes the values of all fields.
        const part = incoming(frame, source, operation.value, node);
        frame.push(part.value);
        const key = part.key;
        if (key !== null) frame.push(key);
        return;
    }
    const root = place.root;
    if (is<Id<Slot>>(root) && place.steps.count === 0) {
        const value = incoming(frame, source, operation.value, node);
        give(frame, source, homes, root, value);
        return;
    }
    const target = stored(frame, source, operation.place);
    const value = incoming(frame, source, operation.value, node);
    assign(frame, target.value, value.value);
    const key = target.key;
    const next = value.key;
    if (key !== null && next !== null) assign(frame, key, next);
}

export function transfer(frame: mut<Frame>, source: Source, homes: Homes, id: OperationId, operation: Transfer): void {
    if (is<Write>(operation)) {
        write(frame, source, homes, id, operation);
    } else if (is<Borrow>(operation)) {
        const loan = lend(frame, source, operation);
        give(frame, source, homes, operation.result, loan);
    } else if (is<Move>(operation)) {
        const value = held(frame, source, operation.place, operation.result);
        give(frame, source, homes, operation.result, value);
    } else {
        const old = held(frame, source, operation.place, operation.result);
        const slot = source.slot(operation.result);
        const value = slot.content.owned() ? copied(frame.link, source.layout, slot.type, old.value) : old.value;
        give(frame, source, homes, operation.result, new Stored(value, old.key));
    }
}
