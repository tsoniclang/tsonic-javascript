import { PairIndex } from "@base/pair-index";
import { Uint32Vector } from "@base/uint32-vector";
import { wayLeft } from "@core/edge";
import type { ScopeId } from "@core/marks";
import type { ScopeExit } from "@core/release";
import type { Verified } from "@core/verified";
import { type borrow, move, type mut, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import { type ExitId, type Exits, failure } from "./exits.js";
import type { Outline } from "./outline.js";
import { finallyForm, type Region } from "./regions.js";
import type { Releases } from "./releases.js";

// The different lists of one region. After `sort` the short ones are first, and the position of a list is its number.
export class Cases {
    // The lists in the order in which they were found.
    private lists: Uint32Vector;
    private known: PairIndex;
    // The list for each number, and the number of each list by its position in `lists`.
    private order: Uint32Vector;
    private numbers: Marks;

    constructor() {
        this.lists = new Uint32Vector(0xffff_ffff);
        this.known = new PairIndex();
        this.order = new Uint32Vector(0xffff_ffff);
        this.numbers = new Marks(0);
    }

    count(): uint32 { return this.lists.count(); }
    at(number: uint32): uint32 { return this.lists.at(this.order.at(number)); }

    add(this: mut<Cases>, list: uint32): void {
        const next = this.lists.count();
        if (this.known.insert(list, 0, next) === null) this.lists.append(list);
    }

    // The number of a list, or null if the region does not need it.
    number(list: uint32): uint32 | null {
        const position = this.known.lookup(list, 0);
        return position === null ? null : this.numbers.at(position);
    }

    // Lists of the same length stay in their order.
    sort(this: mut<Cases>, releases: Releases): void {
        const count = this.lists.count();
        let longest: uint32 = 0;
        for (let position: uint32 = 0; position < count; position += 1) {
            const length = releases.count(this.lists.at(position));
            if (length > longest) longest = length;
        }
        // By length: one more than the first list, and by list the next one.
        let heads = new Marks(longest + 1);
        let rest = new Marks(count);
        for (let position = count; position > 0; position -= 1) {
            const length = releases.count(this.lists.at(position - 1));
            const next = heads.at(length);
            rest.set(position - 1, next);
            heads.set(length, position);
        }
        this.numbers.grow(count);
        for (let length: uint32 = 0; length <= longest; length += 1) {
            for (let row = heads.at(length); row !== 0; row = rest.at(row - 1)) {
                const number = this.order.count();
                this.numbers.set(row - 1, number);
                this.order.append(row - 1);
            }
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
    cases(this: mut<Numbers>, releases: Releases, scope: ScopeId, region: Region): Cases {
        const run = this.code.facts.scopes.at(scope);
        let result = new Cases();
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const exit = this.code.facts.pool.at<ScopeExit>(run, position);
            if (this.inside(region, exit)) result.add(releases.of(this.code.facts.exits.at(exit).releases));
            else if (this.escapes(region, exit)) result.add(0);
        }
        result.sort(releases);
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const exit = this.code.facts.pool.at<ScopeExit>(run, position);
            if (!this.inside(region, exit)) continue;
            const number = result.number(releases.of(this.code.facts.exits.at(exit).releases));
            if (number !== null) this.values.set(exit.position, number + 1);
        }
        return move(result);
    }
}
