import { Id } from "@base/id";
import type { TypeId } from "@types/type-rows";
import type { BodyRows } from "@core/body";
import { ClosureBuild } from "@core/build";
import { Pin } from "@core/transfer";
import type { ModuleConstantKey } from "@core/key";
import type { OperationRow } from "@core/operation";
import { ElementStep, type Place, type PlaceId } from "@core/place";
import type { Slot, SlotId } from "@core/slot";
import type { Verified } from "@core/verified";
import { Nesting } from "@program/nesting";
import type { Program } from "@program/program";
import { type borrow, is, type mut, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import type { Layout } from "../layout/layout.js";
import { PlaceLoans, temporary } from "../layout/loan-place.js";
import { Releases } from "./releases.js";

// The body that is translated, with the answers about it. Nothing here changes.
export class Source {
    readonly program: borrow<Program, program>;
    readonly layout: borrow<Layout, layout>;
    readonly code: borrow<Verified, code>;
    readonly body: uint32;
    readonly releases: Releases;
    private readonly nesting: Nesting;
    // Temporaries with a loan that a closure takes, and loans that only name a place.
    private captured: Marks;
    private readonly names: PlaceLoans;
    // Results of a `Pin`. They hold nothing.
    private pins: Marks;
    // Temporaries in the places of both.
    private kept: Marks;

    constructor(program: Program, layout: Layout, code: Verified, body: uint32) {
        this.program = program;
        this.layout = layout;
        this.code = code;
        this.body = body;
        this.releases = new Releases(code, layout.releasing);
        this.nesting = new Nesting(code);
        this.captured = new Marks(code.body.rows.slots.count());
        this.kept = new Marks(code.body.rows.slots.count());
        this.pins = new Marks(code.body.rows.slots.count());
        this.names = new PlaceLoans(code.body.rows);
        for (let position: uint32 = 0; position < code.body.rows.slots.count(); position += 1) {
            const named = this.names.at(new Id<Slot>(position));
            if (named !== null) this.keep(code.body.rows, named);
        }
        for (let position: uint32 = 0; position < code.body.rows.operations.count(); position += 1) {
            const operation = code.body.rows.operations.at(new Id<OperationRow>(position)).operation;
            if (is<ClosureBuild>(operation)) this.captures(code.body.rows, operation);
            else if (is<Pin>(operation)) this.pins.set(operation.result.position, 1);
        }
    }

    private captures(this: mut<Source>, rows: BodyRows, build: ClosureBuild): void {
        for (let position: uint32 = 0; position < build.captures.count; position += 1) {
            const capture = rows.captures.at(rows.pool.at(build.captures, position));
            const value = capture.value;
            if (!is<Id<Slot>>(value) || !temporary(rows, value) || rows.slots.at(value).content.owned()) continue;
            this.captured.set(value.position, 1);
            this.keep(rows, capture.source);
        }
    }

    // The place is written more than once, so the temporaries in it need variables.
    private keep(this: mut<Source>, rows: BodyRows, id: PlaceId): void {
        const place = rows.places.at(id);
        const root = place.root;
        if (is<Id<Slot>>(root) && temporary(rows, root)) this.kept.set(root.position, 1);
        for (let position: uint32 = 0; position < place.steps.count; position += 1) {
            const step = rows.steps.at(rows.pool.at(place.steps, position));
            if (!is<ElementStep>(step)) continue;
            const index = step.index;
            if (is<Id<Slot>>(index)) this.kept.set(index.position, 1);
        }
    }

    slot(id: SlotId): Slot { return this.code.body.rows.slots.at(id); }
    name(id: SlotId): string | null {
        const name = this.slot(id).name;
        return name === null ? null : name.text;
    }
    place(id: PlaceId): Place { return this.code.body.rows.places.at(id); }

    // Whether the value of a temporary is written where it is used.
    nested(id: SlotId): boolean {
        return this.nesting.nests(id) && !this.pin(id) && this.names.at(id) === null && this.captured.at(id.position) === 0 && this.kept.at(id.position) === 0;
    }

    // Whether a closure takes the loan in the temporary. Then it uses the place itself, and there is no variable.
    lent(id: SlotId): boolean { return this.captured.at(id.position) !== 0; }
    // The place that a loan only names, or null. Such a loan has no variable either.
    named(id: SlotId): PlaceId | null { return this.names.at(id); }
    // Whether the slot only says that a place is held. The output has nothing for it.
    pin(id: SlotId): boolean { return this.pins.at(id.position) !== 0; }
    boxed(id: SlotId): boolean { return this.layout.loans.boxed(this.body, id); }

    // The node of a slot that holds a loan for change.
    node(id: SlotId): uint32 { return this.layout.loans.slot(this.body, id); }

    // Whether the slot holds a base, and its key is somewhere else.
    addressed(id: SlotId): boolean { return this.slot(id).content.mutable() && this.layout.loans.addressed(this.node(id)); }

    // Whether the key is a value of its own beside the base.
    keyed(id: SlotId): boolean { return this.addressed(id) && this.layout.loans.key(this.node(id)) === null; }

    // The same for the result of the body.
    returnsKey(): boolean {
        const result = this.code.body.result;
        if (result === null || !result.content.mutable()) return false;
        const node = this.layout.loans.result(this.program, this.layout.bodies, this.body);
        return this.layout.loans.addressed(node) && this.layout.loans.key(node) === null;
    }

    rootType(place: Place): TypeId {
        const root = place.root;
        return is<Id<Slot>>(root) ? this.slot(root).type : this.constantType(root);
    }

    private constantType(id: Id<ModuleConstantKey>): TypeId { return this.program.rows.moduleConstants.at(id).type; }
}
