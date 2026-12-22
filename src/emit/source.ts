import { Id } from "@base/id";
import type { TypeId } from "@types/type-rows";
import type { ModuleConstantKey } from "@core/key";
import type { Place, PlaceId } from "@core/place";
import type { Slot, SlotId } from "@core/slot";
import type { Verified } from "@core/verified";
import { Nesting } from "@program/nesting";
import type { Program } from "@program/program";
import { type borrow, is, type uint32 } from "tsonic/core";
import type { Layout } from "../layout/layout.js";

// The body that is translated, with the answers about it. Nothing here changes.
export class Source {
    readonly program: borrow<Program, program>;
    readonly layout: borrow<Layout, layout>;
    readonly code: borrow<Verified, code>;
    readonly body: uint32;
    private readonly nesting: Nesting;

    constructor(program: Program, layout: Layout, code: Verified, body: uint32) {
        this.program = program;
        this.layout = layout;
        this.code = code;
        this.body = body;
        this.nesting = new Nesting(code);
    }

    slot(id: SlotId): Slot { return this.code.body.rows.slots.at(id); }
    place(id: PlaceId): Place { return this.code.body.rows.places.at(id); }

    // Whether the value of a temporary is written where it is used.
    nested(id: SlotId): boolean { return this.nesting.nests(id); }
    boxed(id: SlotId): boolean { return this.layout.loans.boxed(this.body, id); }

    // The node of a slot that holds a loan for change.
    node(id: SlotId): uint32 { return this.layout.loans.slot(this.body, id); }

    // Whether the slot holds a base, and its key is somewhere else.
    addressed(id: SlotId): boolean { return this.slot(id).content.mutable() && this.layout.loans.addressed(this.node(id)); }

    // Whether the key is a value of its own beside the base.
    keyed(id: SlotId): boolean { return this.addressed(id) && this.layout.loans.key(this.node(id)) === null; }

    rootType(place: Place): TypeId {
        const root = place.root;
        return is<Id<Slot>>(root) ? this.slot(root).type : this.constantType(root);
    }

    private constantType(id: Id<ModuleConstantKey>): TypeId { return this.program.rows.moduleConstants.at(id).type; }
}
