import { Id } from "@base/id";
import { Uint32Vector } from "@base/uint32-vector";
import { Block } from "@core/block";
import type { Body, BodyRows } from "@core/body";
import { Choose, Loop, Protect, Scope } from "@core/control";
import { rootScope, type ScopeId, type ScopeMark } from "@core/marks";
import type { Operation, OperationId, OperationRow } from "@core/operation";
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
    // For each scope the number of its body, and for each block one more than its scope, or zero.
    private scopes: Marks;
    private marks: Uint32Vector;
    // Blocks whose operations have no number yet.
    private firsts: Uint32Vector;
    private counts: Uint32Vector;

    constructor(body: Body) {
        this.blocks = new Marks(body.rows.operations.count());
        this.positions = new Marks(body.rows.operations.count());
        this.contents = new Marks(body.rows.operations.count());
        this.owners = new Uint32Vector(0xffff_ffff);
        this.scopes = new Marks(body.rows.scopes.count());
        this.marks = new Uint32Vector(0xffff_ffff);
        this.firsts = new Uint32Vector(0xffff_ffff);
        this.counts = new Uint32Vector(0xffff_ffff);
        this.add(body.root, 0);
        // The root block is the body of the root scope, which has no operation.
        this.marks.replace(0, rootScope().position + 1);
        for (let block: uint32 = 0; block < this.owners.count(); block += 1) this.number(body.rows, block);
    }

    count(): uint32 { return this.owners.count(); }
    size(block: uint32): uint32 { return this.counts.at(block); }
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

    // Whether the block is the last one of its operation. In a `Protect` with a finalizer that is the finalizer.
    last(block: uint32): boolean { return block + 1 === this.count() || this.owner(block + 1) !== this.owner(block); }

    // Whether a finalizer runs when the operation leaves the body.
    finalized(rows: BodyRows, operation: OperationId): boolean {
        let block = this.spot(operation).block;
        while (block !== 0) {
            const owner = new Id<OperationRow>(this.owner(block) - 1);
            const around = rows.operations.at(owner).operation;
            if (is<Protect>(around) && around.finalizer !== null && !this.last(block)) return true;
            block = this.spot(owner).block;
        }
        return false;
    }

    // The scope whose body is this block, or null.
    scopeOf(block: uint32): ScopeId | null {
        const mark = this.marks.at(block);
        return mark === 0 ? null : new Id<ScopeMark>(mark - 1);
    }

    // The position in the block of the operation that contains this one.
    inBlock(operation: OperationId, block: uint32): uint32 {
        let spot = this.spot(operation);
        while (spot.block !== block) spot = this.spot(new Id<OperationRow>(this.owner(spot.block) - 1));
        return spot.position;
    }

    // Whether the operation is one of the blocks of the other, at any depth.
    contains(outer: OperationId, operation: OperationId): boolean {
        let block = this.spot(operation).block;
        while (block !== 0) {
            const owner = this.owner(block) - 1;
            if (owner === outer.position) return true;
            block = this.blocks.at(owner);
        }
        return false;
    }

    // Whether the operation is in the block, at any depth.
    within(block: uint32, operation: OperationId): boolean {
        let around = this.spot(operation).block;
        while (around > block) around = this.blocks.at(this.owner(around) - 1);
        return around === block;
    }

    private add(this: mut<Outline>, block: Block, owner: uint32): void {
        this.owners.append(owner);
        this.marks.append(0);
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
            this.marks.replace(next, operation.mark.position + 1);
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
