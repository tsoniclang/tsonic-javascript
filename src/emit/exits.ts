import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Leave, ThrowExit } from "@core/control";
import { type Edge, wayCompleted, wayFailed, wayLeft, wayReleased } from "@core/edge";
import type { ScopeId } from "@core/marks";
import type { OperationId, OperationRow } from "@core/operation";
import { Release, type ReleaseStep, type ScopeExit } from "@core/release";
import type { Run } from "@core/run";
import type { Verified } from "@core/verified";
import { is, move, type mut, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import type { Releasing } from "../layout/release.js";
import type { Outline } from "./outline.js";

export type ExitId = Id<ScopeExit>;

// Whether a release does something in this program.
export function active(code: Verified, releasing: Releasing, step: ReleaseStep): boolean {
    if (is<Release>(step)) return !step.plain && releasing.has(step.type);
    return needed(code, releasing, step.first) || needed(code, releasing, step.second);
}

// Whether the list has a release that does something.
export function needed(code: Verified, releasing: Releasing, releases: Run<ReleaseStep>): boolean {
    for (let position: uint32 = 0; position < releases.count; position += 1) {
        if (active(code, releasing, code.facts.releases.at(code.facts.pool.at(releases, position)))) return true;
    }
    return false;
}

// The releases of the list that do something.
export function activeSteps(code: Verified, releasing: Releasing, releases: Run<ReleaseStep>): IdList<ReleaseStep> {
    let result = new IdList<ReleaseStep>();
    for (let position: uint32 = 0; position < releases.count; position += 1) {
        const id = code.facts.pool.at(releases, position);
        if (active(code, releasing, code.facts.releases.at(id))) result.append(id);
    }
    return move(result);
}

export function stepThrows(code: Verified, releasing: Releasing, step: ReleaseStep): boolean {
    if (is<Release>(step)) return !step.plain && releasing.throws(step.type);
    return listThrows(code, releasing, step.first) || listThrows(code, releasing, step.second);
}

// Whether a release of the list can end with an error.
export function listThrows(code: Verified, releasing: Releasing, releases: Run<ReleaseStep>): boolean {
    for (let position: uint32 = 0; position < releases.count; position += 1) {
        if (stepThrows(code, releasing, code.facts.releases.at(code.facts.pool.at(releases, position)))) return true;
    }
    return false;
}

// Whether the handler of the scope catches what comes over the edge. A `throw` is a failure too.
export function failure(code: Verified, edge: Edge): boolean {
    if (edge.way.same(wayFailed) || edge.way.same(wayReleased)) return true;
    const operation = code.body.rows.operations.at(edge.operation).operation;
    return edge.way.same(wayLeft) && is<Leave>(operation) && is<ThrowExit>(operation.exit);
}

// The exits of each operation, from the inner scope to the outer ones.
export class Exits {
    // One more than the first exit of an operation, or zero, and the same for the exit after another one.
    private firsts: Marks;
    private rest: Marks;
    private needs: Marks;
    // The previous value of a `Write` can fail to close.
    private previous: Marks;
    // The operation ends scopes, and a release of them can fail.
    private ending: Marks;
    // The exits whose edge exists with the closed types of this program.
    private real: Marks;

    constructor(code: Verified, releasing: Releasing, outline: Outline) {
        const operations = code.body.rows.operations.count();
        const exits = code.facts.exits.count();
        this.firsts = new Marks(operations);
        this.rest = new Marks(exits);
        this.needs = new Marks(exits);
        this.previous = new Marks(operations);
        this.ending = new Marks(operations);
        this.real = new Marks(exits);
        for (let position: uint32 = 0; position < operations; position += 1) {
            const facts = code.facts.operations.at(new Id<OperationRow>(position));
            if (listThrows(code, releasing, facts.previous)) this.previous.set(position, 1);
        }
        // A block has a larger number than the one around it, so the inner scopes come to the front of each list.
        for (let block: uint32 = 0; block < outline.count(); block += 1) {
            const scope = outline.scopeOf(block);
            if (scope !== null) this.scope(code, releasing, scope);
        }
        for (let position: uint32 = 0; position < exits; position += 1) {
            if (this.exists(outline, code.facts.exits.at(new Id<ScopeExit>(position)))) this.real.set(position, 1);
        }
    }

    private scope(this: mut<Exits>, code: Verified, releasing: Releasing, scope: ScopeId): void {
        const run = code.facts.scopes.at(scope);
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const id = code.facts.pool.at(run, position);
            const exit = code.facts.exits.at(id);
            const operation = exit.edge.operation.position;
            const first = this.firsts.at(operation);
            this.rest.set(id.position, first);
            this.firsts.set(operation, id.position + 1);
            if (needed(code, releasing, exit.releases)) this.needs.set(id.position, 1);
            const way = exit.edge.way;
            const leaves = way.same(wayCompleted) || way.same(wayLeft);
            if (leaves && listThrows(code, releasing, exit.releases)) this.ending.set(operation, 1);
        }
    }

    private exists(outline: Outline, exit: ScopeExit): boolean {
        if (!exit.edge.way.same(wayReleased)) return true;
        const operation = exit.edge.operation;
        if (this.previous.at(operation.position) !== 0) return true;
        // For the scope of the operation itself the edge belongs to the previous value.
        return this.ending.at(operation.position) !== 0 && outline.spot(operation).block !== outline.scope(exit.scope);
    }

    first(operation: OperationId): ExitId | null { return this.known(this.firsts.at(operation.position)); }
    after(exit: ExitId): ExitId | null { return this.known(this.rest.at(exit.position)); }
    private known(value: uint32): ExitId | null { return value === 0 ? null : new Id<ScopeExit>(value - 1); }

    happens(exit: ExitId): boolean { return this.real.at(exit.position) !== 0; }
    // Whether the edge exists and something has to be released on it.
    matters(exit: ExitId): boolean { return this.happens(exit) && this.needs.at(exit.position) !== 0; }

    replacedThrows(operation: OperationId): boolean { return this.previous.at(operation.position) !== 0; }
    endThrows(operation: OperationId): boolean { return this.ending.at(operation.position) !== 0; }
}
