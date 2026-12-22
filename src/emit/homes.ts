import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import type { BodyRows } from "@core/body";
import { ClosureBuild } from "@core/build";
import type { ScopeMark } from "@core/marks";
import type { OperationId, OperationRow } from "@core/operation";
import { ElementStep, type PlaceId } from "@core/place";
import { Leave, ReturnExit } from "@core/control";
import { ByArm, type Continuation, Release, type ReleaseStep } from "@core/release";
import type { Run } from "@core/run";
import type { Slot, SlotId } from "@core/slot";
import { Write } from "@core/transfer";
import type { Verified } from "@core/verified";
import { Inputs, resultOf } from "@program/inputs";
import { type borrow, type ImplicitlyCopyable, is, type mut, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import type { Layout } from "../layout/layout.js";
import { type Outline, Spot } from "./outline.js";
import { needed, type Regions } from "./regions.js";

// The blocks of a body together with the regions of its scopes. A region has the number of its scope after all blocks.
class Levels {
    private readonly outline: borrow<Outline, outline>;
    private readonly regions: borrow<Regions, regions>;
    // For each block one more than its scope, or zero.
    private scopes: Marks;
    private depths: Marks;

    constructor(outline: Outline, regions: Regions, scopes: uint32) {
        this.outline = outline;
        this.regions = regions;
        this.scopes = new Marks(outline.count());
        for (let position: uint32 = 0; position < scopes; position += 1) {
            const block = outline.scope(new Id<ScopeMark>(position));
            this.scopes.set(block, position + 1);
        }
        this.depths = new Marks(outline.count() + scopes);
        for (let block: uint32 = 1; block < outline.count(); block += 1) {
            const around = this.around(new Spot(block, 0));
            const depth = this.depths.at(around.block) + 1;
            this.depths.set(block, depth);
            const scope = this.scopes.at(block);
            if (scope !== 0) this.depths.set(outline.count() + scope - 1, depth + 1);
        }
    }

    count(): uint32 { return this.depths.count(); }

    // The innermost block or region of a position in a block.
    private innermost(spot: Spot): Spot {
        const scope = this.scopes.at(spot.block);
        if (scope === 0) return spot;
        const region = this.regions.at(new Id<ScopeMark>(scope - 1));
        if (region === null || spot.position < region.first || spot.position > region.last) return spot;
        return new Spot(this.outline.count() + scope - 1, spot.position);
    }

    operation(id: OperationId): Spot { return this.innermost(this.outline.spot(id)); }

    // The position in the next block outside.
    around(spot: Spot): Spot {
        const blocks = this.outline.count();
        if (spot.block < blocks) return this.operation(new Id<OperationRow>(this.outline.owner(spot.block) - 1));
        const region = this.regions.at(new Id<ScopeMark>(spot.block - blocks));
        return region === null ? spot : new Spot(region.block, region.first);
    }

    // The position from which the `catch` or `finally` of the scope sees the slots of this one.
    outside(scope: Id<ScopeMark>, spot: Spot): Spot {
        const region = this.regions.at(scope);
        return region === null ? spot : this.join(spot, new Spot(region.block, region.first));
    }

    // The first of two positions in the innermost block that contains both.
    join(left: Spot, right: Spot): Spot {
        let first = left;
        let second = right;
        while (first.block !== second.block) {
            if (this.depths.at(first.block) >= this.depths.at(second.block)) first = this.around(first);
            else second = this.around(second);
        }
        return first.position <= second.position ? first : second;
    }
}

// Where a slot is declared, and how.
export class Home implements ImplicitlyCopyable {
    readonly spot: Spot;
    // The operation there writes it, and nothing else does.
    readonly constant: boolean;

    constructor(spot: Spot, constant: boolean) {
        this.spot = spot;
        this.constant = constant;
    }
}

// Whether every write of the result is followed by the return, and no finalizer runs in between.
function returnsAtOnce(code: Verified, outline: Outline, result: SlotId): boolean {
    const rows: borrow<BodyRows> = code.body.rows;
    for (let position: uint32 = 0; position < code.facts.continuations.count(); position += 1) {
        const value = code.facts.continuations.at(new Id<Continuation>(position)).value;
        if (value !== null && value.same(result)) return false;
    }
    for (let position: uint32 = 0; position < rows.operations.count(); position += 1) {
        const id = new Id<OperationRow>(position);
        const operation = rows.operations.at(id).operation;
        const other = resultOf(operation);
        if (other !== null && other.same(result)) return false;
        if (!is<Write>(operation)) continue;
        const place = rows.places.at(operation.place);
        const root = place.root;
        if (!is<Id<Slot>>(root) || !root.same(result)) continue;
        const next = outline.following(rows, id);
        if (place.steps.count !== 0 || next === null) return false;
        const following = rows.operations.at(next).operation;
        if (!is<Leave>(following) || !is<ReturnExit>(following.exit)) return false;
    }
    return true;
}

// Finds the home of every slot. An input, the error of a handler and a nested temporary have none.
export class Homes {
    // One more than the block of the first mention, or zero, and the position there.
    private blocks: Marks;
    private positions: Marks;
    // The number of writes, and one more than the last operation that writes.
    private writes: Marks;
    private writers: Marks;
    private constants: Marks;
    private reads: Marks;
    // Every write of the result slot is followed by the return.
    private direct: SlotId | null;

    constructor(code: Verified, layout: Layout, outline: Outline, regions: Regions) {
        const slots = code.body.rows.slots.count();
        const levels = new Levels(outline, regions, code.body.rows.scopes.count());
        this.blocks = new Marks(slots);
        this.positions = new Marks(slots);
        this.writes = new Marks(slots);
        this.writers = new Marks(slots);
        this.reads = new Marks(slots);
        this.constants = new Marks(slots);
        this.direct = null;
        this.operations(code, levels);
        for (let position: uint32 = 0; position < code.body.rows.scopes.count(); position += 1) {
            this.exits(code, layout, levels, new Id<ScopeMark>(position));
        }
        for (let position: uint32 = 0; position < slots; position += 1) if (this.first(levels, position)) this.constants.set(position, 1);
        const result = code.body.result;
        const direct = result !== null && this.reads.at(result.position) === 0 && returnsAtOnce(code, outline, result);
        this.direct = direct ? result : null;
        // The return reads it.
        if (result !== null) this.reads.set(result.position, 1);
    }

    // Whether the only operation that writes the slot is where the slot is declared.
    private first(levels: Levels, slot: uint32): boolean {
        if (this.writes.at(slot) !== 1) return false;
        const written = levels.operation(new Id<OperationRow>(this.writers.at(slot) - 1));
        return written.block + 1 === this.blocks.at(slot) && written.position === this.positions.at(slot);
    }

    // Whether something uses the value after it was written.
    read(slot: SlotId): boolean { return this.reads.at(slot.position) !== 0; }

    // Whether the value is written in the `return` and the slot has no variable.
    returned(slot: SlotId): boolean { return this.direct !== null && this.direct.same(slot); }

    // Whether an operation writes the slot. An input has its value before.
    written(slot: SlotId): boolean { return this.writes.at(slot.position) !== 0; }

    // Null for a slot that no operation mentions.
    at(slot: SlotId): Home | null {
        const block = this.blocks.at(slot.position);
        if (block === 0) return null;
        const spot = new Spot(block - 1, this.positions.at(slot.position));
        return new Home(spot, this.constants.at(slot.position) !== 0);
    }

    private mention(this: mut<Homes>, slot: SlotId, levels: Levels, spot: Spot): void {
        const block = this.blocks.at(slot.position);
        const joined = block === 0 ? spot : levels.join(new Spot(block - 1, this.positions.at(slot.position)), spot);
        this.blocks.set(slot.position, joined.block + 1);
        this.positions.set(slot.position, joined.position);
    }

    private use(this: mut<Homes>, slot: SlotId, levels: Levels, spot: Spot): void {
        this.reads.set(slot.position, 1);
        this.mention(slot, levels, spot);
    }

    private write(this: mut<Homes>, slot: SlotId, levels: Levels, id: OperationId): void {
        const count = this.writes.at(slot.position) + 1;
        this.writes.set(slot.position, count);
        this.writers.set(slot.position, id.position + 1);
        const spot = levels.operation(id);
        this.mention(slot, levels, spot);
    }

    private operations(this: mut<Homes>, code: Verified, levels: Levels): void {
        const rows: borrow<BodyRows> = code.body.rows;
        let inputs = new Inputs();
        for (let position: uint32 = 0; position < rows.operations.count(); position += 1) {
            const id = new Id<OperationRow>(position);
            const operation = rows.operations.at(id).operation;
            const spot = levels.operation(id);
            inputs.read(rows, operation);
            for (let input: uint32 = 0; input < inputs.count(); input += 1) this.use(inputs.at(input).slot, levels, spot);
            if (is<ClosureBuild>(operation)) this.captures(rows, levels, operation, spot);
            const result = resultOf(operation);
            if (result !== null) this.write(result, levels, id);
            if (is<Write>(operation)) {
                const place = rows.places.at(operation.place);
                const root = place.root;
                if (is<Id<Slot>>(root) && place.steps.count === 0) this.write(root, levels, id);
                this.releases(code, levels, code.facts.operations.at(id).previous, spot);
            }
        }
    }

    // A closure uses the captured place itself.
    private captures(this: mut<Homes>, rows: BodyRows, levels: Levels, build: ClosureBuild, spot: Spot): void {
        for (let position: uint32 = 0; position < build.captures.count; position += 1) {
            this.place(rows, levels, rows.captures.at(rows.pool.at(build.captures, position)).source, spot);
        }
    }

    private place(this: mut<Homes>, rows: BodyRows, levels: Levels, id: PlaceId, spot: Spot): void {
        const place = rows.places.at(id);
        const root = place.root;
        if (is<Id<Slot>>(root)) this.use(root, levels, spot);
        for (let position: uint32 = 0; position < place.steps.count; position += 1) {
            const step = rows.steps.at(rows.pool.at(place.steps, position));
            if (!is<ElementStep>(step)) continue;
            const index = step.index;
            if (is<Id<Slot>>(index)) this.use(index, levels, spot);
        }
    }

    // A release in place is at the operation that leaves. The `try` has all the others after it.
    private exits(this: mut<Homes>, code: Verified, layout: Layout, levels: Levels, scope: Id<ScopeMark>): void {
        const exits = code.facts.scopes.at(scope);
        for (let position: uint32 = 0; position < exits.count; position += 1) {
            const exit = code.facts.exits.at(code.facts.pool.at(exits, position));
            if (!needed(code, layout.releasing, exit.releases)) continue;
            const spot = levels.operation(exit.edge.operation);
            this.releases(code, levels, exit.releases, levels.outside(scope, spot));
        }
    }

    private releases(this: mut<Homes>, code: Verified, levels: Levels, run: Run<ReleaseStep>, spot: Spot): void {
        let pending = new IdList<ReleaseStep>();
        for (let position: uint32 = 0; position < run.count; position += 1) pending.append(code.facts.pool.at(run, position));
        while (pending.count() !== 0) {
            const step = code.facts.releases.at(pending.pop());
            if (is<Release>(step)) {
                if (step.plain) continue;
                this.place(code.body.rows, levels, step.place, spot);
                const when = step.when;
                if (is<ByArm>(when)) this.place(code.body.rows, levels, when.place, spot);
            } else {
                for (let position: uint32 = 0; position < step.first.count; position += 1) pending.append(code.facts.pool.at(step.first, position));
                for (let position: uint32 = 0; position < step.second.count; position += 1) pending.append(code.facts.pool.at(step.second, position));
            }
        }
    }
}
