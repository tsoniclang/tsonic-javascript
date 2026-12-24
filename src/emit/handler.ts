import { IdList } from "@base/id-list";
import { Uint32Vector } from "@base/uint32-vector";
import type { ScopeId } from "@core/marks";
import type { ReleaseStep } from "@core/release";
import type { Id } from "@base/id";
import type { borrow, ImplicitlyCopyable, mut, uint32 } from "@platform/core";
import { Binding } from "../tree/binding.js";
import { operatorEqual, operatorGreater } from "../tree/operator.js";
import { Caught, Finalized, If, Protect, Raise, type Statement } from "../tree/statement.js";
import type { Cases } from "./cases.js";
import { binary, integer, reference } from "./expression.js";
import type { Flags } from "./flags.js";
import type { Frame } from "./frame.js";
import { finallyForm, type Region } from "./regions.js";
import { Chain, releaseSteps } from "./release.js";
import type { Releases } from "./releases.js";
import type { Source } from "./source.js";
import { Tails } from "./tails.js";

// A region whose `try` is being written.
export class Open implements ImplicitlyCopyable {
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

// Writes the releases of a body: in the handlers of its scopes, and in place.
export class Handlers {
    private readonly source: borrow<Source, source>;
    private tails: Tails;

    constructor(source: Source) {
        this.source = source;
        this.tails = new Tails();
    }

    // The `try` of a scope with its handler. `body` is complete.
    write(this: mut<Handlers>, frame: mut<Frame>, flags: Flags, open: Open, cases: Cases, body: IdList<Statement>): void {
        const inside = frame.link.tree.block(body);
        let releases = this.select(frame, flags, cases, open.state);
        if (open.region.form.same(finallyForm)) {
            const end = frame.link.tree.block(releases);
            this.abandoned(frame, flags, cases, open.state, new Protect(inside, new Finalized(end)));
            return;
        }
        const error = frame.link.tree.bindings.add(new Binding("error"));
        const thrown = reference(frame.link.tree, error);
        releases.append(frame.link.tree.addStatement(new Raise(thrown)));
        const handler = frame.link.tree.block(releases);
        frame.statement(new Protect(inside, new Caught(error, handler, null)));
    }

    // The statement, with a handler for the results of the returns whose releases have failed.
    private abandoned(this: mut<Handlers>, frame: mut<Frame>, flags: Flags, cases: Cases, state: Id<Binding> | null, whole: Protect): void {
        frame.enter();
        for (let position: uint32 = 0; position < cases.count(); position += 1) this.case(frame, flags, cases.late(position), position, state);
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
    private case(this: mut<Handlers>, frame: mut<Frame>, flags: Flags, list: uint32, position: uint32, state: Id<Binding> | null): void {
        if (list === 0) return;
        if (state === null) return this.whole(frame, flags, list);
        const row = this.tails.list(frame, this.source, flags, list, 0);
        let inside = new IdList<Statement>();
        inside.append(this.tails.at(row));
        const block = frame.link.tree.block(inside);
        const number = reference(frame.link.tree, state);
        const wanted = integer(frame.link.tree, position);
        const test = binary(frame.link.tree, operatorEqual, number, wanted);
        frame.statement(new If(test, block, null));
    }

    // The releases of one list.
    whole(this: mut<Handlers>, frame: mut<Frame>, flags: Flags, list: uint32): void {
        const row = this.tails.list(frame, this.source, flags, list, 0);
        if (row !== 0) frame.include(this.tails.at(row));
    }

    // The releases of the case that the number names.
    private select(this: mut<Handlers>, frame: mut<Frame>, flags: Flags, cases: Cases, state: Id<Binding> | null): IdList<Statement> {
        frame.enter();
        const last = cases.count() - 1;
        if (state === null) this.whole(frame, flags, cases.at(last));
        else if (chained(this.source.releases, cases)) this.tests(frame, flags, cases, state);
        else this.branches(frame, flags, cases, state);
        return frame.leave();
    }

    // Every list is the end of the next one: each release has a smallest number.
    private tests(frame: mut<Frame>, flags: Flags, cases: Cases, state: Id<Binding>): void {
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
            const inside = releaseSteps(frame, this.source, flags, group, true);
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
    private branches(this: mut<Handlers>, frame: mut<Frame>, flags: Flags, cases: Cases, state: Id<Binding>): void {
        for (let position: uint32 = 0; position < cases.count(); position += 1) this.case(frame, flags, cases.at(position), position, state);
    }

    // The lists of several scopes, the innermost first.
    inPlace(this: mut<Handlers>, frame: mut<Frame>, flags: Flags, lists: Uint32Vector): void {
        if (lists.count() === 0) return;
        frame.flush();
        let row: uint32 = 0;
        for (let position = lists.count(); position > 0; position -= 1) {
            row = this.tails.list(frame, this.source, flags, lists.at(position - 1), row);
        }
        frame.include(this.tails.at(row));
    }
}

// Whether every list is the end of the next one.
function chained(releases: Releases, cases: Cases): boolean {
    for (let position: uint32 = 1; position < cases.count(); position += 1) {
        if (!releases.ends(cases.at(position - 1), cases.at(position))) return false;
    }
    return true;
}
