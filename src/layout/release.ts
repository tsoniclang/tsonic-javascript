import { Graph } from "@base/graph";
import { Id } from "@base/id";
import { type Uint32Vector, zeros } from "@base/uint32-vector";
import type { TypeId } from "@types/type-rows";
import type { BodyRows } from "@core/body";
import { ClosureBuild } from "@core/build";
import type { DeliveryKey } from "@core/key";
import type { OperationRow } from "@core/operation";
import type { Slot } from "@core/slot";
import { type Library, libraryAsyncSequence, libraryAtomic, libraryError, libraryMutex, librarySequence, libraryTask, libraryWeak } from "@names/standard";
import { type Cleanup, partType } from "@core/layout";
import type { Program } from "@program/program";
import { type borrow, is, type mut, type uint32 } from "@platform/core";
import type { BodyList } from "@program/body-list";
import { ResourceShape, type Shapes } from "./shape.js";

// Finds the types that have something to release. The order of the parts is in the cleanup of the program.
export class Releasing {
    // From a type to the types that release it.
    private owners: Graph;
    private active: Uint32Vector;
    private throwing: Uint32Vector;
    // One for a type whose own hook can end with an error.
    private hooks: Uint32Vector;

    constructor(program: Program, shapes: Shapes, bodies: BodyList) {
        const count = program.types.count();
        this.owners = new Graph(count);
        this.active = zeros(count);
        this.throwing = zeros(count);
        this.hooks = zeros(count);
        for (let position: uint32 = 0; position < program.rows.cleanups.count(); position += 1) {
            const cleanup: Cleanup = program.rows.cleanups.at(new Id<Cleanup>(position));
            this.cleanup(program, shapes, cleanup);
            const hook = cleanup.hook;
            if (hook === null || !bodies.code(program, hook.position).facts.escapes) continue;
            this.hooks.replace(cleanup.type.position, 1);
            this.throwing.replace(cleanup.type.position, 1);
        }
        for (let position: uint32 = 0; position < program.rows.deliveries.count(); position += 1) {
            const delivery = program.rows.deliveries.at(new Id<DeliveryKey>(position));
            this.owners.connect(delivery.concrete.position, delivery.seen.position);
        }
        for (let body: uint32 = 0; body < bodies.count; body += 1) this.closures(program, bodies, body);
        this.owners.spread(this.active);
        this.owners.spread(this.throwing);
    }

    // Whether a release of this type does something.
    has(type: TypeId): boolean { return this.active.at(type.position) !== 0; }

    // Whether it can end with an error. Then what follows it has to be protected.
    throws(type: TypeId): boolean { return this.throwing.at(type.position) !== 0; }

    // Whether the hook of the type can, without what the parts do.
    hookThrows(type: TypeId): boolean { return this.hooks.at(type.position) !== 0; }

    private cleanup(this: mut<Releasing>, program: Program, shapes: Shapes, cleanup: Cleanup): void {
        const type = cleanup.type.position;
        if (cleanup.hook !== null) this.active.replace(type, 1);
        const shape = shapes.at(cleanup.type);
        if (is<ResourceShape>(shape)) {
            if (counted(shape.library)) this.active.replace(type, 1);
            if (closes(shape.library)) this.throwing.replace(type, 1);
        }
        for (let position: uint32 = 0; position < cleanup.parts.count; position += 1) {
            const part = program.rows.parts.at(program.rows.pool.at(cleanup.parts, position));
            this.owners.connect(partType(part).position, type);
        }
    }

    // A function type releases what any closure of this type owns.
    private closures(this: mut<Releasing>, program: Program, bodies: BodyList, body: uint32): void {
        const rows: borrow<BodyRows> = bodies.code(program, body).body.rows;
        for (let position: uint32 = 0; position < rows.operations.count(); position += 1) {
            const build = rows.operations.at(new Id<OperationRow>(position)).operation;
            if (!is<ClosureBuild>(build)) continue;
            const type = rows.slots.at(build.result).type;
            for (let capture: uint32 = 0; capture < build.captures.count; capture += 1) {
                const value = rows.captures.at(rows.pool.at(build.captures, capture)).value;
                if (!is<Id<Slot>>(value) || !rows.slots.at(value).content.owned()) continue;
                this.owners.connect(rows.slots.at(value).type.position, type.position);
            }
        }
    }
}

// Whether the release runs cleanup of a body, which can fail.
function closes(library: Library): boolean {
    return library.same(libraryTask) || library.same(librarySequence) || library.same(libraryAsyncSequence);
}

// The garbage collector does the rest for the others.
function counted(library: Library): boolean {
    return !library.same(libraryWeak) && !library.same(libraryAtomic) && !library.same(libraryError) && !library.same(libraryMutex);
}
