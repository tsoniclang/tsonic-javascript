import { IdList } from "@base/id-list";
import { Uint32Vector } from "@base/uint32-vector";
import { type EdgeWay, wayClosed, wayCompleted, wayFailed, wayLeft, wayReleased } from "@core/edge";
import type { ScopeId } from "@core/marks";
import type { OperationId } from "@core/operation";
import type { ReleaseStep, ScopeExit } from "@core/release";
import { appendRow, createList, type List, popRow, rowAt, rowCount } from "@platform/list";
import type { Id } from "@base/id";
import { type borrow, type ImplicitlyCopyable, move, type mut, type origins, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import { Binding } from "../tree/binding.js";
import { Assign } from "../tree/expression.js";
import { operatorEqual, operatorGreater, operatorOr } from "../tree/operator.js";
import { Caught, Evaluate, Finalized, If, Protect, Raise, type Statement, Variable } from "../tree/statement.js";
import { type Cases, Numbers } from "./cases.js";
import { binary, type ExpressionId, integer, reference } from "./expression.js";
import { type ExitId, type Exits, failure } from "./exits.js";
import { Flags } from "./flags.js";
import type { Frame } from "./frame.js";
import type { Outline } from "./outline.js";
import { finallyForm, type Region, type Regions } from "./regions.js";
import { Chain, releaseList, releaseSteps } from "./release.js";
import type { Releases } from "./releases.js";
import { assign } from "./result.js";
import type { Source } from "./source.js";
import { Tails } from "./tails.js";

// A region whose `try` is being written.
class Open implements ImplicitlyCopyable {
    readonly scope: ScopeId;
    readonly region: Region;
    // The number, or null if all lists are the same.
    readonly state: Id<Binding> | null;
    // The number of the case that releases nothing.
    readonly nothing: uint32 | null;

    constructor(scope: ScopeId, region: Region, state: Id<Binding> | null, nothing: uint32 | null) {
        this.scope = scope;
        this.region = region;
        this.state = state;
        this.nothing = nothing;
    }
}

// Writes what each scope releases, and the numbers that say which list applies.
export class Scopes {
    private readonly source: borrow<Source, source>;
    private readonly outline: borrow<Outline, outline>;
    private readonly exits: borrow<Exits, exits>;
    private readonly regions: borrow<Regions, regions>;
    private numbers: origins<Numbers, source | outline | exits>;
    flags: Flags;
    private tails: Tails;
    private cases: List<Cases>;
    private open: List<Open>;
    // For each open region one more than the number that its variable has here, or zero if that is not known.
    private known: Uint32Vector;
    // For each scope one more than its position in `open`, or zero.
    private places: Marks;

    constructor(source: Source, outline: Outline, exits: Exits, regions: Regions) {
        this.source = source;
        this.outline = outline;
        this.exits = exits;
        this.regions = regions;
        this.numbers = new Numbers(source.code, outline, exits);
        this.flags = new Flags(source);
        this.tails = new Tails();
        this.cases = createList<Cases>();
        this.open = createList<Open>();
        this.known = new Uint32Vector(0xffff_ffff);
        this.places = new Marks(source.code.body.rows.scopes.count());
    }

    region(scope: ScopeId): Region | null { return this.regions.at(scope); }

    // Before an operation. What is computed so far is computed with the old numbers.
    before(this: mut<Scopes>, frame: mut<Frame>, operation: OperationId): void {
        this.on(frame, operation, wayFailed);
        this.on(frame, operation, wayClosed);
        this.flags.before(frame, operation);
    }

    after(this: mut<Scopes>, frame: mut<Frame>, operation: OperationId): void { this.flags.completed(frame, operation); }

    // Sets the numbers of the open regions for one way out of an operation.
    private on(this: mut<Scopes>, frame: mut<Frame>, operation: OperationId, way: EdgeWay): void {
        let next = this.exits.first(operation);
        while (next !== null) {
            const exit = this.source.code.facts.exits.at(next);
            const number = this.numbers.at(next);
            next = this.exits.after(next);
            if (number === null || !exit.edge.way.same(way)) continue;
            const place = this.places.at(exit.scope.position);
            if (place !== 0) this.set(frame, place - 1, number);
        }
    }

    private set(this: mut<Scopes>, frame: mut<Frame>, place: uint32, number: uint32): void {
        const state = rowAt(this.open, place).state;
        if (state === null || this.known.at(place) === number + 1) return;
        const target = reference(frame.link.tree, state);
        const value = integer(frame.link.tree, number);
        assign(frame, target, value);
        this.known.replace(place, number + 1);
    }

    // The numbers that hold at this point, to come back to them in another branch.
    numbersHere(): Uint32Vector {
        let result = new Uint32Vector(0xffff_ffff);
        for (let place: uint32 = 0; place < this.known.count(); place += 1) result.append(this.known.at(place));
        return move(result);
    }

    restore(this: mut<Scopes>, numbers: Uint32Vector): void {
        for (let place: uint32 = 0; place < numbers.count(); place += 1) this.known.replace(place, numbers.at(place));
    }

    // Two ways come together. A number is known if both agree.
    join(this: mut<Scopes>, numbers: Uint32Vector): void {
        for (let place: uint32 = 0; place < numbers.count(); place += 1) if (this.known.at(place) !== numbers.at(place)) this.known.replace(place, 0);
    }

    // Control can come here from any operation inside this one, which began with these numbers.
    meet(this: mut<Scopes>, operation: OperationId, numbers: Uint32Vector): void {
        this.restore(numbers);
        for (let place: uint32 = 0; place < this.known.count(); place += 1) {
            const known = this.known.at(place);
            if (known !== 0 && this.changes(rowAt(this.open, place).scope, operation, known - 1)) this.known.replace(place, 0);
        }
    }

    // Whether an exit inside the operation has another number.
    private changes(scope: ScopeId, operation: OperationId, known: uint32): boolean {
        const run = this.source.code.facts.scopes.at(scope);
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const exit = this.source.code.facts.pool.at<ScopeExit>(run, position);
            const number = this.numbers.at(exit);
            if (number === null || number === known) continue;
            if (this.outline.contains(operation, this.source.code.facts.exits.at(exit).edge.operation)) return true;
        }
        return false;
    }

    // The number of the first exit in the region.
    private initial(scope: ScopeId, block: uint32): uint32 {
        const run = this.source.code.facts.scopes.at(scope);
        let first: uint32 | null = null;
        let result: uint32 = 0;
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const exit = this.source.code.facts.pool.at<ScopeExit>(run, position);
            const number = this.numbers.at(exit);
            if (number === null) continue;
            const place = this.outline.inBlock(this.source.code.facts.exits.at(exit).edge.operation, block);
            if (first !== null && place >= first) continue;
            first = place;
            result = number;
        }
        return result;
    }

    // Begins the `try` of a scope. Its statements follow until `leave`.
    enter(this: mut<Scopes>, frame: mut<Frame>, scope: ScopeId, region: Region): void {
        const cases = this.numbers.cases(this.source.releases, scope, region);
        const nothing = cases.number(0, 0);
        let state: Id<Binding> | null = null;
        let known: uint32 = 0;
        frame.flush();
        if (cases.count() > 1) {
            known = this.initial(scope, region.block);
            const binding = frame.link.tree.bindings.add(new Binding("state"));
            const value = integer(frame.link.tree, known);
            frame.statement(new Variable(binding, value));
            state = binding;
        }
        appendRow(this.cases, move(cases));
        appendRow(this.open, new Open(scope, region, state, nothing));
        this.known.append(known + 1);
        this.places.set(scope.position, rowCount(this.open));
        frame.enter();
    }

    // The `try` with its handler. `body` is complete.
    leave(this: mut<Scopes>, frame: mut<Frame>, body: IdList<Statement>): void {
        const open = popRow(this.open);
        const cases = popRow(this.cases);
        this.known.pop();
        this.places.set(open.scope.position, 0);
        const inside = frame.link.tree.block(body);
        let releases = this.select(frame, cases, open.state);
        if (open.region.form.same(finallyForm)) {
            const end = frame.link.tree.block(releases);
            this.abandoned(frame, cases, open.state, new Protect(inside, new Finalized(end)));
            return;
        }
        const error = frame.link.tree.bindings.add(new Binding("error"));
        const thrown = reference(frame.link.tree, error);
        releases.append(frame.link.tree.addStatement(new Raise(thrown)));
        const handler = frame.link.tree.block(releases);
        frame.statement(new Protect(inside, new Caught(error, handler, null)));
    }

    // The statement, with a handler for the results of the returns whose releases have failed.
    private abandoned(this: mut<Scopes>, frame: mut<Frame>, cases: Cases, state: Id<Binding> | null, whole: Protect): void {
        frame.enter();
        for (let position: uint32 = 0; position < cases.count(); position += 1) this.case(frame, cases.late(position), position, state);
        let releases = frame.leave();
        if (releases.count() === 0) {
            frame.statement(whole);
            return;
        }
        const error = frame.link.tree.bindings.add(new Binding("error"));
        const thrown = reference(frame.link.tree, error);
        releases.append(frame.link.tree.addStatement(new Raise(thrown)));
        const handler = frame.link.tree.block(releases);
        let inside = new IdList<Statement>();
        inside.append(frame.link.tree.addStatement(whole));
        const body = frame.link.tree.block(inside);
        frame.statement(new Protect(body, new Caught(error, handler, null)));
    }

    // The releases of a list if the number is this one.
    private case(this: mut<Scopes>, frame: mut<Frame>, list: uint32, position: uint32, state: Id<Binding> | null): void {
        if (list === 0) return;
        if (state === null) return this.whole(frame, list);
        const row = this.tails.list(frame, this.source, this.flags, list, 0);
        let inside = new IdList<Statement>();
        inside.append(this.tails.at(row));
        const block = frame.link.tree.block(inside);
        const number = reference(frame.link.tree, state);
        const wanted = integer(frame.link.tree, position);
        const test = binary(frame.link.tree, operatorEqual, number, wanted);
        frame.statement(new If(test, block, null));
    }

    private whole(this: mut<Scopes>, frame: mut<Frame>, list: uint32): void {
        const row = this.tails.list(frame, this.source, this.flags, list, 0);
        if (row !== 0) frame.include(this.tails.at(row));
    }

    // The releases of the case that the number names.
    private select(this: mut<Scopes>, frame: mut<Frame>, cases: Cases, state: Id<Binding> | null): IdList<Statement> {
        frame.enter();
        const last = cases.count() - 1;
        if (state === null) this.whole(frame, cases.at(last));
        else if (chained(this.source.releases, cases)) this.tests(frame, cases, state);
        else this.branches(frame, cases, state);
        return frame.leave();
    }

    // Every list is the end of the next one: each release has a smallest number.
    private tests(frame: mut<Frame>, cases: Cases, state: Id<Binding>): void {
        let chain = new Chain();
        // The first case that contains what is left of the longest list.
        let least = cases.count() - 1;
        let list = cases.at(least);
        while (list !== 0) {
            const shorter: uint32 = least === 0 ? 0 : cases.at(least - 1);
            // Two cases can differ only in what they release after an error.
            if (list === shorter) {
                least -= 1;
                continue;
            }
            let group = new IdList<ReleaseStep>();
            let throws = false;
            while (list !== shorter) {
                const step = this.source.releases.first(list);
                group.append(step);
                if (this.source.releases.fails(step)) throws = true;
                list = this.source.releases.rest(list);
            }
            const inside = releaseSteps(frame, this.source, this.flags, group, true);
            if (least === 0) {
                // The last group. What can throw in it is protected already.
                for (let row: uint32 = 0; row < inside.count(); row += 1) chain.include(inside.at(row), false);
                break;
            }
            const number = reference(frame.link.tree, state);
            const limit = integer(frame.link.tree, least - 1);
            const test = binary(frame.link.tree, operatorGreater, number, limit);
            const block = frame.link.tree.block(inside);
            chain.add(frame.link.tree, new If(test, block, null), throws);
            least -= 1;
        }
        const statements = chain.finish(frame.link.tree);
        for (let row: uint32 = 0; row < statements.count(); row += 1) frame.include(statements.at(row));
    }

    // One branch for each list.
    private branches(this: mut<Scopes>, frame: mut<Frame>, cases: Cases, state: Id<Binding>): void {
        for (let position: uint32 = 0; position < cases.count(); position += 1) this.case(frame, cases.at(position), position, state);
    }

    // The end of a scope: its last operation has completed.
    end(this: mut<Scopes>, frame: mut<Frame>, scope: ScopeId, last: OperationId): void {
        let next = this.exits.first(last);
        while (next !== null) {
            const id: ExitId = next;
            next = this.exits.after(id);
            const exit = this.source.code.facts.exits.at(id);
            if (!exit.scope.same(scope) || !exit.edge.way.same(wayCompleted)) continue;
            const list: uint32 = this.numbers.at(id) === null ? this.source.releases.of(exit.releases) : 0;
            this.finish(frame, last, list);
            return;
        }
    }

    private finish(this: mut<Scopes>, frame: mut<Frame>, last: OperationId, list: uint32): void {
        this.on(frame, last, wayCompleted);
        if (this.exits.endThrows(last)) this.on(frame, last, wayReleased);
        // The value that the scope gives is computed before, and the one of a `return` too.
        if (list === 0) return;
        frame.flush();
        this.whole(frame, list);
    }

    // The lists of several scopes, the innermost first.
    private inPlace(this: mut<Scopes>, frame: mut<Frame>, lists: Uint32Vector): void {
        if (lists.count() === 0) return;
        frame.flush();
        let row: uint32 = 0;
        for (let position = lists.count(); position > 0; position -= 1) {
            row = this.tails.list(frame, this.source, this.flags, lists.at(position - 1), row);
        }
        frame.include(this.tails.at(row));
    }

    // Before a `Leave`: the releases of all scopes that it leaves, from the inner to the outer ones.
    leaving(this: mut<Scopes>, frame: mut<Frame>, operation: OperationId): void {
        this.flags.on(frame, operation, wayLeft);
        this.on(frame, operation, wayLeft);
        const throws = this.exits.endThrows(operation);
        let lists = new Uint32Vector(0xffff_ffff);
        let next = this.exits.first(operation);
        while (next !== null) {
            const id: ExitId = next;
            next = this.exits.after(id);
            const exit = this.source.code.facts.exits.at(id);
            if (!exit.edge.way.same(wayLeft) || failure(this.source.code, exit.edge) || this.numbers.at(id) !== null) continue;
            const own = this.source.releases.of(exit.releases);
            if (own !== 0) lists.append(own);
            const scope = exit.scope;
            if (throws && this.exits.late(this.source.code.facts, id) === null) this.empty(frame, scope);
        }
        if (throws) this.on(frame, operation, wayReleased);
        this.inPlace(frame, lists);
    }

    // The `try` of the scope releases nothing any more.
    private empty(this: mut<Scopes>, frame: mut<Frame>, scope: ScopeId): void {
        const place = this.places.at(scope.position);
        if (place === 0) return;
        const nothing = rowAt(this.open, place - 1).nothing;
        if (nothing !== null) this.set(frame, place - 1, nothing);
    }

    // At the beginning of a finalizer: for each open region the variable with the number that the finalizer would replace, or null.
    save(this: mut<Scopes>, frame: mut<Frame>, protect: OperationId, finalizer: uint32): List<Id<Binding> | null> {
        let result = createList<Id<Binding> | null>();
        for (let place: uint32 = 0; place < rowCount(this.open); place += 1) {
            const open = rowAt(this.open, place);
            const restored = open.state === null ? null : this.numbers.restored(open.scope, protect, finalizer);
            let saved: Id<Binding> | null = null;
            if (open.state !== null && restored !== null && restored.number === null) {
                const binding = frame.link.tree.bindings.add(new Binding("before"));
                const value = reference(frame.link.tree, open.state);
                frame.statement(new Variable(binding, value));
                saved = binding;
            }
            appendRow<Id<Binding> | null>(result, saved);
        }
        return move(result);
    }

    // At the end of the finalizer, if control gets there. What waits goes on with its own number.
    giveBack(this: mut<Scopes>, frame: mut<Frame>, protect: OperationId, finalizer: uint32, saved: List<Id<Binding> | null>): void {
        for (let place: uint32 = 0; place < rowCount(saved); place += 1) {
            const open = rowAt(this.open, place);
            const restored = open.state === null ? null : this.numbers.restored(open.scope, protect, finalizer);
            if (open.state === null || restored === null) continue;
            const before = rowAt(saved, place);
            if (restored.number !== null) this.set(frame, place, restored.number);
            else if (before !== null) {
                const target = reference(frame.link.tree, open.state);
                const value = reference(frame.link.tree, before);
                assign(frame, target, value);
            }
        }
    }

    previousThrows(operation: OperationId): boolean { return this.exits.replacedThrows(operation); }

    // The release of the previous value of a `Write`, which comes before the store.
    previous(this: mut<Scopes>, frame: mut<Frame>, operation: OperationId): IdList<Statement> {
        const list = this.source.releases.of(this.source.code.facts.operations.at(operation).previous);
        if (this.exits.replacedThrows(operation)) this.on(frame, operation, wayReleased);
        return releaseList(frame, this.source, this.flags, list, false);
    }
}

// Whether every list is the end of the next one.
function chained(releases: Releases, cases: Cases): boolean {
    for (let position: uint32 = 1; position < cases.count(); position += 1) {
        if (!releases.ends(cases.at(position - 1), cases.at(position))) return false;
    }
    return true;
}
