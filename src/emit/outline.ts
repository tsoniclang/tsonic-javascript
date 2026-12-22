import { Uint32Vector } from "@base/uint32-vector";
import { Block } from "@core/block";
import type { Body, BodyRows } from "@core/body";
import { Choose, Loop, Protect, Scope } from "@core/control";
import type { ScopeId } from "@core/marks";
import type { Operation, OperationId } from "@core/operation";
import { type ImplicitlyCopyable, is, type mut, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";

// An operation by its block and its position there.
export class Spot implements ImplicitlyCopyable {
    readonly block: uint32;
    readonly position: uint32;

    constructor(block: uint32, position: uint32) {
        this.block = block;
        this.position = position;
    }
}

// The blocks of a body as a tree. The root has the number 0, and a block has a larger number than the one around it.
export class Outline {
    private blocks: Marks;
    private positions: Marks;
    // One more than the operation that contains the block. The root has zero.
    private owners: Uint32Vector;
    // For each operation with blocks the number of its first one.
    private contents: Marks;
    // For each scope the number of its body.
    private scopes: Marks;
    // Blocks whose operations have no number yet.
    private firsts: Uint32Vector;
    private counts: Uint32Vector;

    constructor(body: Body) {
        this.blocks = new Marks(body.rows.operations.count());
        this.positions = new Marks(body.rows.operations.count());
        this.contents = new Marks(body.rows.operations.count());
        this.owners = new Uint32Vector(0xffff_ffff);
        this.scopes = new Marks(body.rows.scopes.count());
        this.firsts = new Uint32Vector(0xffff_ffff);
        this.counts = new Uint32Vector(0xffff_ffff);
        this.add(body.root, 0);
        for (let block: uint32 = 0; block < this.owners.count(); block += 1) this.number(body.rows, block);
    }

    count(): uint32 { return this.owners.count(); }
    spot(operation: OperationId): Spot { return new Spot(this.blocks.at(operation.position), this.positions.at(operation.position)); }

    // The operation at a position of a block.
    operation(rows: BodyRows, spot: Spot): OperationId {
        return rows.operation(new Block(this.firsts.at(spot.block), this.counts.at(spot.block)), spot.position);
    }

    // The operation after this one in the same block, or null.
    following(rows: BodyRows, operation: OperationId): OperationId | null {
        const spot = this.spot(operation);
        if (spot.position + 1 === this.counts.at(spot.block)) return null;
        return this.operation(rows, new Spot(spot.block, spot.position + 1));
    }

    // The number of the first block that belongs to the operation.
    inside(operation: OperationId): uint32 { return this.contents.at(operation.position); }

    // One more than the position of the operation that contains the block, or zero for the root.
    owner(block: uint32): uint32 { return this.owners.at(block); }
    scope(scope: ScopeId): uint32 { return this.scopes.at(scope.position); }

    private add(this: mut<Outline>, block: Block, owner: uint32): void {
        this.owners.append(owner);
        this.firsts.append(block.first);
        this.counts.append(block.count);
    }

    private number(this: mut<Outline>, rows: BodyRows, block: uint32): void {
        const inside = new Block(this.firsts.at(block), this.counts.at(block));
        for (let position: uint32 = 0; position < inside.count; position += 1) {
            const id = rows.operation(inside, position);
            this.blocks.set(id.position, block);
            this.positions.set(id.position, position);
            this.contents.set(id.position, this.owners.count());
            this.contained(rows.operations.at(id).operation, id.position + 1);
        }
    }

    // Adds the blocks of an operation in the order in which they are written.
    private contained(this: mut<Outline>, operation: Operation, owner: uint32): void {
        if (is<Scope>(operation)) {
            const next = this.owners.count();
            this.scopes.set(operation.mark.position, next);
            this.add(operation.body, owner);
        } else if (is<Choose>(operation)) {
            this.add(operation.yes, owner);
            this.add(operation.no, owner);
        } else if (is<Loop>(operation)) {
            this.add(operation.body, owner);
            this.add(operation.step, owner);
        } else if (is<Protect>(operation)) {
            this.add(operation.body, owner);
            const handler = operation.handler;
            if (handler !== null) this.add(handler.body, owner);
            const finalizer = operation.finalizer;
            if (finalizer !== null) this.add(finalizer.body, owner);
        }
    }
}
