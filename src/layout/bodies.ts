import { Id } from "@base/id";
import type { Body } from "@core/body";
import type { ClosureId, ClosureKey, InstanceId, InstanceKey } from "@core/key";
import type { Slot, SlotId } from "@core/slot";
import type { Verified } from "@core/verified";
import type { Program } from "@program/program";
import type { borrow, uint32 } from "tsonic/core";
import { Marks } from "./graph.js";

// All bodies of a program under one number: first the instances, then the closures.
export class Bodies {
    readonly instances: uint32;
    readonly count: uint32;

    constructor(program: Program) {
        this.instances = program.rows.instances.count();
        this.count = this.instances + program.rows.closures.count();
    }

    instance(id: InstanceId): uint32 { return id.position; }
    closure(id: ClosureId): uint32 { return this.instances + id.position; }

    code(program: Program, body: uint32): borrow<Verified, program> {
        if (body < this.instances) return program.rows.instances.at(new Id<InstanceKey>(body)).code;
        return program.rows.closures.at(new Id<ClosureKey>(body - this.instances)).code;
    }
}

// One number for each slot of each body.
export class SlotSpace {
    private bases: Marks;
    readonly count: uint32;

    constructor(program: Program, bodies: Bodies) {
        this.bases = new Marks(bodies.count);
        let next: uint32 = 0;
        for (let body: uint32 = 0; body < bodies.count; body += 1) {
            this.bases.set(body, next);
            next += bodies.code(program, body).body.rows.slots.count();
        }
        this.count = next;
    }

    at(body: uint32, slot: SlotId): uint32 { return this.bases.at(body) + slot.position; }

    // The slot at a position of the inputs or captures of a body.
    listed(program: Program, bodies: Bodies, body: uint32, capture: boolean, position: uint32): uint32 {
        const code: borrow<Body> = bodies.code(program, body).body;
        const run = capture ? code.captures : code.inputs;
        return this.at(body, code.rows.pool.at<Slot>(run, position));
    }
}
