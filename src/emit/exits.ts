import { Id } from "@base/id";
import { Leave, ThrowExit } from "@core/control";
import { type Edge, wayCompleted, wayFailed, wayLeft, wayReleased } from "@core/edge";
import type { ScopeId } from "@core/marks";
import type { OperationId, OperationRow } from "@core/operation";
import type { ScopeExit } from "@core/release";
import type { Verified } from "@core/verified";
import { type borrow, is, type mut, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import type { Outline } from "./outline.js";
import type { Releases } from "./releases.js";
import type { Source } from "./source.js";

export type ExitId = Id<ScopeExit>;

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

    constructor(source: Source, outline: Outline) {
        const code: borrow<Verified> = source.code;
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
            if (source.releases.throws(source.releases.of(facts.previous))) this.previous.set(position, 1);
        }
        // A block has a larger number than the one around it, so the inner scopes come to the front of each list.
        for (let block: uint32 = 0; block < outline.count(); block += 1) {
            const scope = outline.scopeOf(block);
            if (scope !== null) this.scope(code, source.releases, scope);
        }
        for (let position: uint32 = 0; position < exits; position += 1) {
            if (this.exists(outline, code.facts.exits.at(new Id<ScopeExit>(position)))) this.real.set(position, 1);
        }
    }

    private scope(this: mut<Exits>, code: Verified, releases: Releases, scope: ScopeId): void {
        const run = code.facts.scopes.at(scope);
        for (let position: uint32 = 0; position < run.count; position += 1) {
            const id = code.facts.pool.at(run, position);
            const exit = code.facts.exits.at(id);
            const operation = exit.edge.operation.position;
            const first = this.firsts.at(operation);
            this.rest.set(id.position, first);
            this.firsts.set(operation, id.position + 1);
            const list = releases.of(exit.releases);
            if (list !== 0) this.needs.set(id.position, 1);
            const way = exit.edge.way;
            const leaves = way.same(wayCompleted) || way.same(wayLeft);
            if (leaves && releases.throws(list)) this.ending.set(operation, 1);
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
