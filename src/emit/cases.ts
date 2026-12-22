import { IdList } from "@base/id-list";
import { PairIndex } from "@base/pair-index";
import { Uint32Vector } from "@base/uint32-vector";
import { wayClosed, wayFailed, wayLeft } from "@core/edge";
import type { ScopeId } from "@core/marks";
import type { ReleaseStep, ScopeExit } from "@core/release";
import type { Verified } from "@core/verified";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import { type borrow, type ImplicitlyCopyable, move, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import type { Releasing } from "../layout/release.js";
import { activeSteps, type ExitId, type Exits, failure } from "./exits.js";
import type { Outline } from "./outline.js";
import { finallyForm, type Region } from "./regions.js";

// What the `catch` and the `finally` of a region release: two positions in the lists.
class Case implements ImplicitlyCopyable {
    readonly caught: uint32;
    readonly final: uint32;

    constructor(caught: uint32, final: uint32) {
        this.caught = caught;
        this.final = final;
    }
}

// The exits of an operation that can fail and can be closed. For other operations both are the same.
class Ways implements ImplicitlyCopyable {
    readonly failed: ExitId;
    readonly other: ExitId;

    constructor(failed: ExitId, other: ExitId) {
        this.failed = failed;
        this.other = other;
    }
}

function sameSteps(left: IdList<ReleaseStep>, right: IdList<ReleaseStep>): boolean {
    if (left.count() !== right.count()) return false;
    for (let position: uint32 = 0; position < left.count(); position += 1) if (!left.at(position).same(right.at(position))) return false;
    return true;
}

// The lists of one region, the short ones first, and the number of each exit.
export class Cases {
    private lists: List<IdList<ReleaseStep>>;
    // From a run in the pool to its list.
    private known: PairIndex;
    private rows: List<Case>;
    private pairs: PairIndex;
    private empty: uint32 | null;

    constructor() {
        this.lists = createList<IdList<ReleaseStep>>();
        this.known = new PairIndex();
        this.rows = createList<Case>();
        this.pairs = new PairIndex();
        this.empty = null;
        const nothing = new IdList<ReleaseStep>();
        appendRow(this.lists, move(nothing));
    }

    count(): uint32 { return rowCount(this.rows); }
    caught(position: uint32): borrow<IdList<ReleaseStep>, this> {
        const list = rowAt(this.rows, position).caught;
        return rowAt(this.lists, list);
    }
    final(position: uint32): borrow<IdList<ReleaseStep>, this> {
        const list = rowAt(this.rows, position).final;
        return rowAt(this.lists, list);
    }

    // The case that releases nothing, if the region needs one.
    nothing(): uint32 | null { return this.empty; }

    // Whether a failure releases something else than the `finally`.
    differ(): boolean {
        for (let position: uint32 = 0; position < this.count(); position += 1) {
            const row = rowAt(this.rows, position);
            if (row.caught !== row.final) return true;
        }
        return false;
    }

    private list(this: mut<Cases>, code: Verified, releasing: Releasing, exit: ExitId): uint32 {
        const run = code.facts.exits.at(exit).releases;
        const known = this.known.lookup(run.first, run.count);
        if (known !== null) return known;
        const steps = activeSteps(code, releasing, run);
        let position: uint32 = 0;
        while (position < rowCount(this.lists) && !sameSteps(rowAt(this.lists, position), steps)) position += 1;
        if (position === rowCount(this.lists)) appendRow(this.lists, move(steps));
        this.known.insert(run.first, run.count, position);
        return position;
    }

    add(this: mut<Cases>, caught: uint32, final: uint32): void {
        const next = this.count();
        if (this.pairs.insert(caught, final, next) === null) appendRow(this.rows, new Case(caught, final));
    }

    addExit(this: mut<Cases>, code: Verified, releasing: Releasing, exit: Ways, whole: boolean): void {
        const caught = this.list(code, releasing, exit.failed);
        let final: uint32 = 0;
        if (whole) final = this.list(code, releasing, exit.other);
        this.add(caught, final);
    }

    // The number of an exit after `sort`.
    number(this: mut<Cases>, code: Verified, releasing: Releasing, exit: Ways, whole: boolean): uint32 {
        const caught = this.list(code, releasing, exit.failed);
        let final: uint32 = 0;
        if (whole) final = this.list(code, releasing, exit.other);
        const position = this.pairs.lookup(caught, final);
        if (position === null) throw new Error("An exit without a number");
        return position;
    }

    private size(list: uint32): uint32 { return rowAt(this.lists, list).count(); }

    private before(left: Case, right: Case): boolean {
        const first = this.size(left.final);
        const second = this.size(right.final);
        return first === second ? this.size(left.caught) < this.size(right.caught) : first < second;
    }

    sort(this: mut<Cases>): void {
        let order = createList<Case>();
        let used = new Marks(this.count());
        while (rowCount(order) !== this.count()) {
            let best: uint32 | null = null;
            for (let position: uint32 = 0; position < this.count(); position += 1) {
                if (used.at(position) !== 0) continue;
                if (best === null || this.before(rowAt(this.rows, position), rowAt(this.rows, best))) best = position;
            }
            if (best === null) break;
            used.set(best, 1);
            const row = rowAt(this.rows, best);
            appendRow(order, row);
        }
        this.rows = move(order);
        this.pairs = new PairIndex();
        for (let position: uint32 = 0; position < this.count(); position += 1) {
            const row = rowAt(this.rows, position);
            this.pairs.insert(row.caught, row.final, position);
        }
        this.empty = this.pairs.lookup(0, 0);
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

    private ways(exit: ExitId): Ways {
        const row = this.code.facts.exits.at(exit);
        const failed = row.edge.way.same(wayFailed);
        if (!failed && !row.edge.way.same(wayClosed)) return new Ways(exit, exit);
        const other = failed ? wayClosed : wayFailed;
        let next = this.exits.first(row.edge.operation);
        while (next !== null) {
            const candidate = this.code.facts.exits.at(next);
            if (candidate.scope.same(row.scope) && candidate.edge.way.same(other)) return failed ? new Ways(exit, next) : new Ways(next, exit);
            next = this.exits.after(next);
        }
        return new Ways(exit, exit);
    }

    // Finds the cases of a region and gives their numbers to its exits.
    cases(this: mut<Numbers>, releasing: Releasing, scope: ScopeId, region: Region): Cases {
        const run = this.code.facts.scopes.at(scope);
        const whole = region.form.same(finallyForm);
        let result = new Cases();
        let empty = false;
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const exit = this.code.facts.pool.at<ScopeExit>(run, position);
            if (this.inside(region, exit)) result.addExit(this.code, releasing, this.ways(exit), whole);
            else if (this.escapes(region, exit)) empty = true;
        }
        if (empty || (whole && result.differ())) result.add(0, 0);
        result.sort();
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const exit = this.code.facts.pool.at<ScopeExit>(run, position);
            if (!this.inside(region, exit)) continue;
            const value = result.number(this.code, releasing, this.ways(exit), whole);
            this.values.set(exit.position, value + 1);
        }
        return move(result);
    }
}
