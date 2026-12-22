import { Id } from "@base/id";
import { Protect } from "@core/control";
import { type Edge, wayClosed, wayFailed, wayLeft } from "@core/edge";
import type { ScopeMark } from "@core/marks";
import type { OperationRow } from "@core/operation";
import { Release, type ReleaseStep } from "@core/release";
import type { Run } from "@core/run";
import type { Verified } from "@core/verified";
import { appendRow, createList, type List, rowAt } from "@platform/list";
import { type ImplicitlyCopyable, is, type uint32 } from "tsonic/core";
import type { Releasing } from "../layout/release.js";
import type { Outline } from "./outline.js";

class Form implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
    same(other: Form): boolean { return this.label === other.label; }
}

export type { Form };

// Only a failure needs the releases.
export const catchForm = new Form("catch");
// Closing, or a way out through a written finalizer, needs them as well.
export const finallyForm = new Form("finally");

// The operations of a scope that its `try` contains: positions in the body of the scope, both included.
export class Region implements ImplicitlyCopyable {
    readonly block: uint32;
    readonly first: uint32;
    readonly last: uint32;
    readonly form: Form;

    constructor(block: uint32, first: uint32, last: uint32, form: Form) {
        this.block = block;
        this.first = first;
        this.last = last;
        this.form = form;
    }
}

// Whether a release does something in this program.
export function active(releasing: Releasing, step: ReleaseStep): boolean {
    return !is<Release>(step) || (!step.plain && releasing.has(step.type));
}

// Whether the list has a release that does something.
export function needed(code: Verified, releasing: Releasing, releases: Run<ReleaseStep>): boolean {
    for (let position: uint32 = 0; position < releases.count; position += 1) {
        const id = code.facts.pool.at(releases, position);
        const step = code.facts.releases.at(id);
        if (active(releasing, step)) return true;
    }
    return false;
}

export class Regions {
    private rows: List<Region | null>;

    constructor(code: Verified, releasing: Releasing, outline: Outline) {
        this.rows = createList<Region | null>();
        for (let position: uint32 = 0; position < code.body.rows.scopes.count(); position += 1) {
            const scope = new Id<ScopeMark>(position);
            const row = region(code, releasing, outline, scope);
            appendRow(this.rows, row);
        }
    }

    at(scope: Id<ScopeMark>): Region | null { return rowAt(this.rows, scope.position); }
}

function region(code: Verified, releasing: Releasing, outline: Outline, scope: Id<ScopeMark>): Region | null {
    const block = outline.scope(scope);
    const exits = code.facts.scopes.at(scope);
    let result: Region | null = null;
    for (let position: uint32 = 0; position < exits.count; position += 1) {
        const exit = code.facts.exits.at(code.facts.pool.at(exits, position));
        if (!needed(code, releasing, exit.releases)) continue;
        const form = formOf(code, outline, block, exit.edge);
        if (form !== null) result = extend(result, block, inside(outline, block, exit.edge), form);
    }
    return result;
}

function extend(known: Region | null, block: uint32, position: uint32, form: Form): Region {
    if (known === null) return new Region(block, position, position, form);
    const first = position < known.first ? position : known.first;
    const last = position > known.last ? position : known.last;
    return new Region(block, first, last, known.form.same(finallyForm) ? finallyForm : form);
}

// The form that the edge needs, or null if its releases can be written in place.
function formOf(code: Verified, outline: Outline, block: uint32, edge: Edge): Form | null {
    if (edge.way.same(wayFailed)) return catchForm;
    if (edge.way.same(wayClosed)) return finallyForm;
    return edge.way.same(wayLeft) && crosses(code, outline, block, edge) ? finallyForm : null;
}

// Whether a written finalizer runs between the operation and the end of the scope.
function crosses(code: Verified, outline: Outline, block: uint32, edge: Edge): boolean {
    let spot = outline.spot(edge.operation);
    while (spot.block !== block) {
        const owner = new Id<OperationRow>(outline.owner(spot.block) - 1);
        const operation = code.body.rows.operations.at(owner).operation;
        // The finalizer does not run again when it leaves by itself.
        if (is<Protect>(operation) && operation.finalizer !== null && !last(outline, spot.block, owner)) return true;
        spot = outline.spot(owner);
    }
    return false;
}

// Whether the block is the last one of its operation. In a `Protect` with a finalizer that is the finalizer.
function last(outline: Outline, block: uint32, owner: Id<OperationRow>): boolean {
    return block + 1 === outline.count() || outline.owner(block + 1) !== owner.position + 1;
}

// The position in the block of the operation that contains the edge.
function inside(outline: Outline, block: uint32, edge: Edge): uint32 {
    let spot = outline.spot(edge.operation);
    while (spot.block !== block) spot = outline.spot(new Id<OperationRow>(outline.owner(spot.block) - 1));
    return spot.position;
}
