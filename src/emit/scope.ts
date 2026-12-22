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
import { activeSteps, type ExitId, type Exits, failure, stepThrows } from "./exits.js";
import type { Frame } from "./frame.js";
import type { Outline } from "./outline.js";
import { finallyForm, type Region, type Regions } from "./regions.js";
import { Chain, Flags, releaseSteps } from "./release.js";
import { assign } from "./result.js";
import type { Source } from "./source.js";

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
        const cases = this.numbers.cases(this.source.layout.releasing, scope, region);
        const nothing = cases.nothing();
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
        const whole = open.region.form.same(finallyForm);
        let final: IdList<Statement> | null = null;
        if (whole) final = this.select(frame, cases, open.state, false);
        if (whole && !cases.differ()) {
            if (final === null) return;
            const end = frame.link.tree.block(final);
            frame.statement(new Protect(inside, new Finalized(end)));
            return;
        }
        const error = frame.link.tree.bindings.add(new Binding("error"));
        let handler = this.select(frame, cases, open.state, true);
        if (whole && open.state !== null && open.nothing !== null) {
            const target = reference(frame.link.tree, open.state);
            const value = integer(frame.link.tree, open.nothing);
            const row = frame.link.tree.expressions.add(new Assign(target, value));
            handler.append(frame.link.tree.addStatement(new Evaluate(row)));
        }
        const thrown = reference(frame.link.tree, error);
        handler.append(frame.link.tree.addStatement(new Raise(thrown)));
        const caught = frame.link.tree.block(handler);
        const end = final === null ? null : frame.link.tree.block(final);
        frame.statement(new Protect(inside, new Caught(error, caught, end)));
    }

    // The releases of the case that the number names.
    private select(frame: mut<Frame>, cases: Cases, state: Id<Binding> | null, caught: boolean): IdList<Statement> {
        frame.enter();
        const last = cases.count() - 1;
        if (state === null) {
            const all = releaseSteps(frame, this.source, this.flags, listOf(cases, last, caught));
            for (let position: uint32 = 0; position < all.count(); position += 1) frame.include(all.at(position));
        } else if (chained(cases, caught)) this.tests(frame, cases, state, caught);
        else this.branches(frame, cases, state, caught);
        return frame.leave();
    }

    // Every list is the end of the next one: each release has a smallest number.
    private tests(frame: mut<Frame>, cases: Cases, state: Id<Binding>, caught: boolean): void {
        const longest: borrow<IdList<ReleaseStep>> = listOf(cases, cases.count() - 1, caught);
        const count = longest.count();
        let chain = new Chain();
        let position: uint32 = 0;
        while (position < count) {
            const least = smallest(cases, caught, count - position);
            let group = new IdList<ReleaseStep>();
            let throws = false;
            while (position < count && smallest(cases, caught, count - position) === least) {
                const step = longest.at(position);
                group.append(step);
                if (stepThrows(this.source.code, this.source.layout.releasing, this.source.code.facts.releases.at(step))) throws = true;
                position += 1;
            }
            const inside = releaseSteps(frame, this.source, this.flags, group);
            if (least === 0) {
                // The last group. What can throw in it is protected already.
                for (let row: uint32 = 0; row < inside.count(); row += 1) chain.include(inside.at(row), false);
                continue;
            }
            const number = reference(frame.link.tree, state);
            const limit = integer(frame.link.tree, least - 1);
            const test = binary(frame.link.tree, operatorGreater, number, limit);
            const block = frame.link.tree.block(inside);
            chain.add(frame.link.tree, new If(test, block, null), throws);
        }
        const statements = chain.finish(frame.link.tree);
        for (let row: uint32 = 0; row < statements.count(); row += 1) frame.include(statements.at(row));
    }

    // One branch for each list.
    private branches(frame: mut<Frame>, cases: Cases, state: Id<Binding>, caught: boolean): void {
        let done = new Marks(cases.count());
        for (let position: uint32 = 0; position < cases.count(); position += 1) {
            if (done.at(position) !== 0) continue;
            const list: borrow<IdList<ReleaseStep>> = listOf(cases, position, caught);
            let test = equals(frame, state, position);
            for (let other = position + 1; other < cases.count(); other += 1) {
                if (!ends(listOf(cases, other, caught), list) || listOf(cases, other, caught).count() !== list.count()) continue;
                done.set(other, 1);
                const next = equals(frame, state, other);
                test = binary(frame.link.tree, operatorOr, test, next);
            }
            if (list.count() === 0) continue;
            const inside = releaseSteps(frame, this.source, this.flags, list);
            const block = frame.link.tree.block(inside);
            frame.statement(new If(test, block, null));
        }
    }

    // The end of a scope: its last operation has completed.
    end(this: mut<Scopes>, frame: mut<Frame>, scope: ScopeId, last: OperationId): void {
        let next = this.exits.first(last);
        while (next !== null) {
            const id: ExitId = next;
            next = this.exits.after(id);
            const exit = this.source.code.facts.exits.at(id);
            if (!exit.scope.same(scope) || !exit.edge.way.same(wayCompleted)) continue;
            let steps = new IdList<ReleaseStep>();
            if (this.numbers.at(id) === null) steps = activeSteps(this.source.code, this.source.layout.releasing, exit.releases);
            this.finish(frame, last, steps);
            return;
        }
    }

    private finish(this: mut<Scopes>, frame: mut<Frame>, last: OperationId, steps: IdList<ReleaseStep>): void {
        this.on(frame, last, wayCompleted);
        if (this.exits.endThrows(last)) this.on(frame, last, wayReleased);
        this.inPlace(frame, steps);
    }

    private inPlace(frame: mut<Frame>, steps: IdList<ReleaseStep>): void {
        if (steps.count() === 0) return;
        // The value that the scope or the `return` gives is computed before.
        frame.flush();
        const statements = releaseSteps(frame, this.source, this.flags, steps);
        for (let position: uint32 = 0; position < statements.count(); position += 1) frame.include(statements.at(position));
    }

    // Before a `Leave`: the releases of all scopes that it leaves, from the inner to the outer ones.
    leaving(this: mut<Scopes>, frame: mut<Frame>, operation: OperationId): void {
        this.flags.on(frame, operation, wayLeft);
        this.on(frame, operation, wayLeft);
        const throws = this.exits.endThrows(operation);
        if (throws) this.on(frame, operation, wayReleased);
        let steps = new IdList<ReleaseStep>();
        let next = this.exits.first(operation);
        while (next !== null) {
            const id: ExitId = next;
            next = this.exits.after(id);
            const exit = this.source.code.facts.exits.at(id);
            if (!exit.edge.way.same(wayLeft) || failure(this.source.code, exit.edge) || this.numbers.at(id) !== null) continue;
            const own = activeSteps(this.source.code, this.source.layout.releasing, exit.releases);
            for (let position: uint32 = 0; position < own.count(); position += 1) steps.append(own.at(position));
            const scope = exit.scope;
            if (throws) this.empty(frame, scope);
        }
        this.inPlace(frame, steps);
    }

    // The `try` of the scope releases nothing any more.
    private empty(this: mut<Scopes>, frame: mut<Frame>, scope: ScopeId): void {
        const place = this.places.at(scope.position);
        if (place === 0) return;
        const nothing = rowAt(this.open, place - 1).nothing;
        if (nothing !== null) this.set(frame, place - 1, nothing);
    }

    previousThrows(operation: OperationId): boolean { return this.exits.replacedThrows(operation); }

    // The release of the previous value of a `Write`, which comes before the store.
    previous(this: mut<Scopes>, frame: mut<Frame>, operation: OperationId): IdList<Statement> {
        const run = this.source.code.facts.operations.at(operation).previous;
        const steps = activeSteps(this.source.code, this.source.layout.releasing, run);
        if (this.exits.replacedThrows(operation)) this.on(frame, operation, wayReleased);
        return releaseSteps(frame, this.source, this.flags, steps);
    }
}

function listOf(cases: Cases, position: uint32, caught: boolean): borrow<IdList<ReleaseStep>, cases> {
    return caught ? cases.caught(position) : cases.final(position);
}

function equals(frame: mut<Frame>, state: Id<Binding>, value: uint32): ExpressionId {
    const left = reference(frame.link.tree, state);
    const right = integer(frame.link.tree, value);
    return binary(frame.link.tree, operatorEqual, left, right);
}

// Whether the second list is the end of the first.
function ends(longer: IdList<ReleaseStep>, shorter: IdList<ReleaseStep>): boolean {
    if (shorter.count() > longer.count()) return false;
    const skipped = longer.count() - shorter.count();
    for (let position: uint32 = 0; position < shorter.count(); position += 1) {
        if (!longer.at(skipped + position).same(shorter.at(position))) return false;
    }
    return true;
}

function chained(cases: Cases, caught: boolean): boolean {
    for (let position: uint32 = 1; position < cases.count(); position += 1) {
        if (!ends(listOf(cases, position, caught), listOf(cases, position - 1, caught))) return false;
    }
    return true;
}

// The first case whose list has so many releases.
function smallest(cases: Cases, caught: boolean, count: uint32): uint32 {
    let position: uint32 = 0;
    while (listOf(cases, position, caught).count() < count) position += 1;
    return position;
}
