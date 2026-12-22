import { IdList } from "@base/id-list";
import { PairIndex } from "@base/pair-index";
import { Uint32Vector } from "@base/uint32-vector";
import { wayLeft } from "@core/edge";
import type { ScopeId } from "@core/marks";
import type { ReleaseStep, ScopeExit } from "@core/release";
import type { Verified } from "@core/verified";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import { type borrow, move, type mut, type owned, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import type { Releasing } from "../layout/release.js";
import { activeSteps, type ExitId, type Exits, failure } from "./exits.js";
import type { Outline } from "./outline.js";
import { finallyForm, type Region } from "./regions.js";

function sameSteps(left: IdList<ReleaseStep>, right: IdList<ReleaseStep>): boolean {
    if (left.count() !== right.count()) return false;
    for (let position: uint32 = 0; position < left.count(); position += 1) if (!left.at(position).same(right.at(position))) return false;
    return true;
}

// The different lists of one region. After `sort` the short ones are first, and the position of a list is its number.
export class Cases {
    private lists: List<IdList<ReleaseStep>>;
    // From a run in the pool to its list.
    private known: PairIndex;
    // The list for each number, and the number of each list.
    private order: Uint32Vector;
    private numbers: Marks;
    private empty: uint32 | null;

    constructor() {
        this.lists = createList<IdList<ReleaseStep>>();
        this.known = new PairIndex();
        this.order = new Uint32Vector(0xffff_ffff);
        this.numbers = new Marks(0);
        this.empty = null;
    }

    count(): uint32 { return rowCount(this.lists); }
    at(number: uint32): borrow<IdList<ReleaseStep>, this> { return rowAt(this.lists, this.order.at(number)); }

    // The number that releases nothing, if the region needs one.
    nothing(): uint32 | null {
        const empty = this.empty;
        return empty === null ? null : this.numbers.at(empty);
    }

    // The position of the list with these steps, which is added if it is new.
    private list(this: mut<Cases>, steps: owned<IdList<ReleaseStep>>): uint32 {
        for (let position: uint32 = 0; position < this.count(); position += 1) if (sameSteps(rowAt(this.lists, position), steps)) return position;
        appendRow(this.lists, move(steps));
        return this.count() - 1;
    }

    addEmpty(this: mut<Cases>): void {
        const position = this.list(new IdList<ReleaseStep>());
        this.empty = position;
    }

    add(this: mut<Cases>, code: Verified, releasing: Releasing, exit: ExitId): void {
        const run = code.facts.exits.at(exit).releases;
        if (this.known.lookup(run.first, run.count) !== null) return;
        const position = this.list(activeSteps(code, releasing, run));
        this.known.insert(run.first, run.count, position);
    }

    // The number of an exit that was added.
    number(code: Verified, exit: ExitId): uint32 {
        const run = code.facts.exits.at(exit).releases;
        const position = this.known.lookup(run.first, run.count);
        if (position === null) throw new Error("An exit without a number");
        return this.numbers.at(position);
    }

    sort(this: mut<Cases>): void {
        const count = this.count();
        let used = new Marks(count);
        this.numbers.grow(count);
        while (this.order.count() < count) {
            let best: uint32 | null = null;
            for (let position: uint32 = 0; position < count; position += 1) {
                if (used.at(position) !== 0) continue;
                if (best === null || rowAt(this.lists, position).count() < rowAt(this.lists, best).count()) best = position;
            }
            if (best === null) break;
            used.set(best, 1);
            const number = this.order.count();
            this.numbers.set(best, number);
            this.order.append(best);
        }
    }
}

// The number of each exit that goes through the `try` of its scope.
export class Numbers {
    private readonly code: borrow<Verified, code>;
    private readonly outline: borrow<Outline, outline>;
    private readonly exits: borrow<Exits, exits>;
    // One more than the number, or zero.
    private values: Marks;

    constructor(code: Verified, outline: Outline, exits: Exits) {
        this.code = code;
        this.outline = outline;
        this.exits = exits;
        this.values = new Marks(code.facts.exits.count());
    }

    at(exit: ExitId): uint32 | null {
        const value = this.values.at(exit.position);
        return value === 0 ? null : value - 1;
    }

    private within(region: Region, exit: ExitId): boolean {
        const operation = this.code.facts.exits.at(exit).edge.operation;
        const position = this.outline.inBlock(operation, region.block);
        return position >= region.first && position <= region.last;
    }

    private inside(region: Region, exit: ExitId): boolean {
        if (!this.exits.happens(exit) || !this.within(region, exit)) return false;
        return region.form.same(finallyForm) || failure(this.code, this.code.facts.exits.at(exit).edge);
    }

    // Whether a release in place is inside the `try` of its own scope and can fail there.
    private escapes(region: Region, exit: ExitId): boolean {
        const edge = this.code.facts.exits.at(exit).edge;
        return edge.way.same(wayLeft) && this.exits.endThrows(edge.operation) && this.within(region, exit);
    }

    // Finds the cases of a region and gives their numbers to its exits.
    cases(this: mut<Numbers>, releasing: Releasing, scope: ScopeId, region: Region): Cases {
        const run = this.code.facts.scopes.at(scope);
        let result = new Cases();
        let empty = false;
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const exit = this.code.facts.pool.at<ScopeExit>(run, position);
            if (this.inside(region, exit)) result.add(this.code, releasing, exit);
            else if (this.escapes(region, exit)) empty = true;
        }
        if (empty) result.addEmpty();
        result.sort();
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const exit = this.code.facts.pool.at<ScopeExit>(run, position);
            if (!this.inside(region, exit)) continue;
            this.values.set(exit.position, result.number(this.code, exit) + 1);
        }
        return move(result);
    }
}
