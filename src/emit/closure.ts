import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import type { ClosureBuild } from "@core/build";
import { type PlaceId, TargetStep } from "@core/place";
import { CaptureSlot, type Slot, type SlotId } from "@core/slot";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import { type ImplicitlyCopyable, is, move, type mut, type uint32 } from "@platform/core";
import { stepAt, storageDepth } from "../layout/place.js";
import { Binding } from "../tree/binding.js";
import { Arrow, Element, type Expression, Member } from "../tree/expression.js";
import { Routine } from "../tree/routine.js";
import { Evaluate, Variable } from "../tree/statement.js";
import { type ExpressionId, integer, member, reference } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Homes } from "./homes.js";
import { incoming, Stored } from "./place.js";
import { Chain, released } from "./release.js";
import { assign, boxed, keyName } from "./result.js";
import type { Source } from "./source.js";

// The place with constants for its base and its indexes, so that it means the same later.
function pinned(frame: mut<Frame>, value: ExpressionId): ExpressionId {
    let steps = new IdList<Expression>();
    let current = value;
    while (true) {
        const row = frame.link.tree.expressions.at(current);
        if (is<Member>(row)) {
            steps.append(current);
            current = row.object;
        } else if (is<Element>(row)) {
            steps.append(current);
            current = row.object;
        } else break;
    }
    let result = frame.keep(current, null);
    while (steps.count() !== 0) {
        const row = frame.link.tree.expressions.at(steps.pop());
        if (is<Member>(row)) result = member(frame.link.tree, result, row.name);
        else if (is<Element>(row)) {
            const index = frame.keep(row.index, null);
            result = frame.link.tree.expressions.add(new Element(result, index));
        }
    }
    return result;
}

// Whether a closure can use the place as it is: a whole variable, or a place that the closure around it uses already.
// `borrows` is true for a new loan of the place, and false for a loan that the place holds.
export function lasting(source: Source, homes: Homes, id: PlaceId, borrows: boolean): boolean {
    const place = source.place(id);
    const root = place.root;
    if (!is<Id<Slot>>(root)) return false;
    const depth = storageDepth(source.code.body.rows, source.layout.shapes, place, source.rootType(place));
    if (source.slot(root).content.owned()) return depth === 0;
    if (!is<CaptureSlot>(source.slot(root).role) || homes.written(root)) return false;
    if (!borrows) return depth === 0;
    return depth === 1 && is<TargetStep>(stepAt(source.code.body.rows, place, 0));
}

// A loan for the closure that takes this temporary. From here on the temporary stands for the place.
export function keepPlace(frame: mut<Frame>, slot: SlotId, loan: Stored, whole: boolean): void {
    const value = whole ? loan.value : pinned(frame, loan.value);
    frame.storage.place(slot, value);
    const key = loan.key;
    if (key === null) return;
    const kept = frame.keep(key, null);
    frame.storage.setKey(slot, kept);
}

// What the body of a closure uses for a capture.
class Captured implements ImplicitlyCopyable {
    readonly slot: SlotId;
    readonly home: ExpressionId;
    readonly key: ExpressionId | null;
    // The array that holds the capture.
    readonly box: ExpressionId | null;
    readonly released: boolean;

    constructor(slot: SlotId, stored: Stored, box: ExpressionId | null, released: boolean) {
        this.slot = slot;
        this.home = stored.value;
        this.key = stored.key;
        this.box = box;
        this.released = released;
    }
}

export type { Captured };

function variable(frame: mut<Frame>, name: string | null, value: ExpressionId): ExpressionId {
    const binding = frame.link.tree.bindings.add(new Binding(name));
    frame.statement(new Variable(binding, value));
    return reference(frame.link.tree, binding);
}

// A variable beside the closure, or the one that the value is in already.
function own(frame: mut<Frame>, inside: Source, homes: Homes, slot: SlotId, given: Stored): Stored {
    const name = inside.name(slot);
    const key = given.key;
    if (homes.written(slot)) {
        const value = variable(frame, name, given.value);
        return new Stored(value, key === null ? null : variable(frame, keyName(name), key));
    }
    const value = inside.slot(slot).content.owned() ? frame.keep(given.value, name) : pinned(frame, given.value);
    return new Stored(value, key === null ? null : frame.keep(key, keyName(name)));
}

// The captures of a closure in their order. `inside` is its body, and `homes` belongs to that body.
export function captured(frame: mut<Frame>, source: Source, inside: Source, homes: Homes, operation: ClosureBuild): List<Captured> {
    let result = createList<Captured>();
    for (let position: uint32 = 0; position < operation.captures.count; position += 1) {
        const from = source.code.body.rows.captures.at(source.code.body.rows.pool.at(operation.captures, position)).value;
        const slot = inside.code.body.rows.pool.at<Slot>(inside.code.body.captures, position);
        const row = inside.slot(slot);
        const given = incoming(frame, source, from, inside.node(slot));
        const releases = is<Id<Slot>>(from) && row.content.owned() && inside.layout.releasing.has(row.type);
        if (inside.boxed(slot)) {
            const box = boxed(frame, inside.name(slot), given.value);
            const zero = integer(frame.link.tree, 0);
            const home = frame.link.tree.expressions.add(new Element(box, zero));
            appendRow(result, new Captured(slot, new Stored(home, null), box, releases));
            continue;
        }
        const ready = is<Id<Slot>>(from) && source.lent(from) && !homes.written(slot);
        const stored = ready ? given : own(frame, inside, homes, slot, given);
        appendRow(result, new Captured(slot, stored, null, releases));
    }
    return move(result);
}

// Puts the captures into the frame of the closure.
export function install(frame: mut<Frame>, captures: List<Captured>): void {
    for (let position: uint32 = 0; position < rowCount(captures); position += 1) {
        const row = rowAt(captures, position);
        frame.storage.place(row.slot, row.home);
        const key = row.key;
        if (key !== null) frame.storage.setKey(row.slot, key);
        const box = row.box;
        if (box !== null) frame.storage.setBox(row.slot, box);
    }
}

// The function that releases the captures, the last one first. Null if there is nothing to release.
function releaseArrow(frame: mut<Frame>, inside: Source, captures: List<Captured>): ExpressionId | null {
    let chain = new Chain();
    let found = false;
    for (let position = rowCount(captures); position > 0; position -= 1) {
        const row = rowAt(captures, position - 1);
        if (!row.released) continue;
        found = true;
        const type = inside.slot(row.slot).type;
        const call = released(frame.link, inside.program, inside.layout, type, row.home);
        chain.add(frame.link.tree, new Evaluate(call), inside.layout.releasing.throws(type));
    }
    if (!found) return null;
    const statements = chain.finish(frame.link.tree);
    const body = frame.link.tree.block(statements);
    const parameters = frame.link.tree.bindings.run(new IdList<Binding>());
    return frame.link.tree.expressions.add(new Arrow(new Routine(parameters, body), false));
}

// The closure as a value: the arrow, and its release if it has one.
export function closureValue(frame: mut<Frame>, inside: Source, captures: List<Captured>, routine: Routine, name: string | null): ExpressionId {
    const arrow = frame.link.tree.expressions.add(new Arrow(routine, false));
    const release = releaseArrow(frame, inside, captures);
    if (release === null) return arrow;
    const value = frame.keep(arrow, name);
    const target = member(frame.link.tree, value, "release");
    assign(frame, target, release);
    return value;
}
