import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import type { Body } from "@core/body";
import { Begin, Complete } from "@core/build";
import { Leave, ReturnExit } from "@core/control";
import type { Operation, OperationId, OperationRow } from "@core/operation";
import { FieldStep, type PlaceId } from "@core/place";
import { ByArm, Release, type ReleaseStep, type ScopeExit } from "@core/release";
import type { Run } from "@core/run";
import type { Slot, SlotId } from "@core/slot";
import { Write } from "@core/transfer";
import type { Verified } from "@core/verified";
import { Inputs } from "@core/inputs";
import { is, type mut, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import type { Layout } from "../layout/layout.js";
import { written } from "../layout/order.js";
import { ClassShape } from "../layout/shape.js";
import type { Levels } from "./levels.js";
import type { Outline } from "./outline.js";
import { active, needed } from "./exits.js";

// The number of fields of a class.
function width(layout: Layout, begin: Begin): uint32 {
    const shape = layout.shapes.at(begin.type);
    return is<ClassShape>(shape) ? shape.layout.fields.count : 0;
}

// The object whose construction ends with the operation, or null. A return ends the one of a constructor. In another
// function it gives the result, which nothing builds.
export function finished(body: Body, operation: Operation): SlotId | null {
    if (is<Complete>(operation)) return operation.object;
    return is<Leave>(operation) && is<ReturnExit>(operation.exit) ? body.result : null;
}

// Finds the objects that are written as one literal: `Begin`, a write of each field in order, and the end.
export class Literals {
    // By operation: is it one of the operations that build a literal.
    private parts: Marks;
    // By slot while its object is built: one more than the last operation of it, or zero.
    private last: Marks;
    // By slot: how many fields are written, and how many the class has.
    private done: Marks;
    private fields: Marks;
    // By operation: one more than the operation of the same object before it.
    private prior: Marks;
    // The objects that are built now, the innermost one last. Their parts cannot be mixed.
    private open: IdList<Slot>;

    constructor(code: Verified, layout: Layout, outline: Outline, levels: Levels) {
        const slots = code.body.rows.slots.count();
        const operations = code.body.rows.operations.count();
        this.parts = new Marks(operations);
        this.prior = new Marks(operations);
        this.last = new Marks(slots);
        this.done = new Marks(slots);
        this.fields = new Marks(slots);
        this.open = new IdList<Slot>();
        const releases = new FieldReleases(code, layout);
        const order = written(code.body.rows, code.body.root);
        let inputs = new Inputs();
        for (let position: uint32 = 0; position < order.count(); position += 1) {
            const id = order.at(position);
            const operation = code.body.rows.operations.at(id).operation;
            if (is<Begin>(operation)) {
                this.begin(id, operation, width(layout, operation));
                continue;
            }
            const kept = this.continued(code, id);
            if (kept !== null && !is<Write>(operation)) this.complete(code, levels, outline, id, kept);
            inputs.read(code.body.rows, operation);
            for (let input: uint32 = 0; input < inputs.count(); input += 1) {
                const slot = inputs.at(input).slot;
                if (kept === null || !slot.same(kept)) this.last.set(slot.position, 0);
            }
            releases.stop(id, this.last);
        }
    }

    // Whether the operation is part of a literal.
    has(id: OperationId): boolean { return this.parts.at(id.position) !== 0; }

    private begin(this: mut<Literals>, id: OperationId, operation: Begin, fields: uint32): void {
        const slot = operation.result.position;
        this.open.append(operation.result);
        this.last.set(slot, fields === 0 ? 0 : id.position + 1);
        this.done.set(slot, 0);
        this.fields.set(slot, fields);
    }

    // The object that this operation goes on building, or null.
    private continued(this: mut<Literals>, code: Verified, id: OperationId): SlotId | null {
        const operation = code.body.rows.operations.at(id).operation;
        const object = is<Write>(operation) ? this.written(code, id, operation) : finished(code.body, operation);
        if (object === null) return null;
        const last = this.last.at(object.position);
        if (last === 0) return null;
        while (!this.open.at(this.open.count() - 1).same(object)) {
            const inner = this.open.pop();
            this.last.set(inner.position, 0);
        }
        this.prior.set(id.position, last);
        this.last.set(object.position, id.position + 1);
        return object;
    }

    // The object if this is the write of its next field.
    private written(this: mut<Literals>, code: Verified, id: OperationId, operation: Write): SlotId | null {
        const place = code.body.rows.places.at(operation.place);
        const root = place.root;
        if (!is<Id<Slot>>(root) || place.steps.count !== 1 || code.facts.operations.at(id).previous.count !== 0) return null;
        const step = code.body.rows.steps.at(code.body.rows.pool.at(place.steps, 0));
        const next = this.done.at(root.position);
        if (!is<FieldStep>(step) || step.position !== next || this.last.at(root.position) === 0) return null;
        this.done.set(root.position, next + 1);
        return root;
    }

    // A name that a write inside a `try` gives to a value is not visible outside of it.
    private complete(this: mut<Literals>, code: Verified, levels: Levels, outline: Outline, id: OperationId, object: SlotId): void {
        this.last.set(object.position, 0);
        if (this.done.at(object.position) !== this.fields.at(object.position) || outline.finalized(code.body.rows, id)) return;
        const block = levels.operation(id).block;
        for (let part = this.prior.at(id.position); part !== 0; part = this.prior.at(part - 1)) {
            const inside = levels.operation(new Id<OperationRow>(part - 1)).block;
            // `Begin` writes nothing, so a `try` can end after it.
            const begins = this.prior.at(part - 1) === 0;
            if (!levels.opens(inside, block) && !(begins && levels.opens(block, inside))) return;
        }
        for (let part = id.position + 1; part !== 0; part = this.prior.at(part - 1)) this.parts.set(part - 1, 1);
    }
}

// The slots that a release needs, by the operation whose edge needs it.
class FieldReleases {
    // By operation: one more than its first row, or zero. Then rows of a slot and the next row.
    private heads: Marks;
    private slots: Marks;
    private rest: Marks;

    constructor(code: Verified, layout: Layout) {
        this.heads = new Marks(code.body.rows.operations.count());
        this.slots = new Marks(0);
        this.rest = new Marks(0);
        for (let position: uint32 = 0; position < code.facts.exits.count(); position += 1) {
            const exit = code.facts.exits.at(new Id<ScopeExit>(position));
            if (needed(code, layout.releasing, exit.releases)) this.list(code, layout, exit.edge.operation, exit.releases);
        }
    }

    private list(this: mut<FieldReleases>, code: Verified, layout: Layout, id: OperationId, run: Run<ReleaseStep>): void {
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const step = code.facts.releases.at(code.facts.pool.at(run, position));
            if (is<Release>(step)) {
                if (!active(code, layout.releasing, step)) continue;
                this.place(code, id, step.place);
                const when = step.when;
                if (is<ByArm>(when)) this.place(code, id, when.place);
            } else {
                this.list(code, layout, id, step.first);
                this.list(code, layout, id, step.second);
            }
        }
    }

    private place(this: mut<FieldReleases>, code: Verified, id: OperationId, place: PlaceId): void {
        const root = code.body.rows.places.at(place).root;
        if (!is<Id<Slot>>(root)) return;
        const row = this.slots.count();
        this.slots.grow(row + 1);
        this.rest.grow(row + 1);
        this.slots.set(row, root.position);
        const next = this.heads.at(id.position);
        this.rest.set(row, next);
        this.heads.set(id.position, row + 1);
    }

    // The objects that a release needs at this operation are no literals.
    stop(id: OperationId, objects: mut<Marks>): void {
        for (let row = this.heads.at(id.position); row !== 0; row = this.rest.at(row - 1)) objects.set(this.slots.at(row - 1), 0);
    }
}
