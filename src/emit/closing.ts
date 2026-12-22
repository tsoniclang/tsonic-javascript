import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Await, Protect, Scope, Yield } from "@core/control";
import { wayClosed } from "@core/edge";
import type { OperationId, OperationRow } from "@core/operation";
import type { Verified } from "@core/verified";
import { is, move, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import type { Releasing } from "../layout/release.js";
import { Binding } from "../tree/binding.js";
import { Assign, YieldValue } from "../tree/expression.js";
import { TruthLiteral } from "../tree/literal.js";
import { Caught, Evaluate, If, Protect as Guarded, Raise, type Statement, Variable } from "../tree/statement.js";
import { type Exits, listThrows } from "./exits.js";
import { type ExpressionId, reference } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Outline } from "./outline.js";

// Closing a generator runs its `finally` blocks. An error in one of them would be caught by a `catch` further out, but
// a body that is closed cannot go on. The handlers that such an error can reach pass it on.
export class Closing {
    // The handlers, by their `Protect`, and the operations that wait inside them.
    private handlers: Marks;
    private waits: Marks;
    private needed: boolean;
    // A variable that is true while the body waits, and stays true if it is closed.
    private closing: Id<Binding> | null;

    constructor(code: Verified, releasing: Releasing, outline: Outline, exits: Exits) {
        const count = code.body.rows.operations.count();
        this.handlers = new Marks(count);
        this.waits = new Marks(count);
        this.needed = false;
        this.closing = null;
        for (let position: uint32 = 0; position < count; position += 1) {
            const id = new Id<OperationRow>(position);
            const operation = code.body.rows.operations.at(id).operation;
            if (is<Await>(operation) || is<Yield>(operation)) this.outward(code, releasing, outline, exits, id);
        }
    }

    // Goes from the suspension to the root. What ends on the way can fail from the first such release or finalizer on.
    private outward(this: mut<Closing>, code: Verified, releasing: Releasing, outline: Outline, exits: Exits, wait: OperationId): void {
        let fails = false;
        let block = outline.spot(wait).block;
        while (block !== 0) {
            const owner = new Id<OperationRow>(outline.owner(block) - 1);
            const operation = code.body.rows.operations.at(owner).operation;
            if (is<Scope>(operation) && closeThrows(code, releasing, exits, wait, operation)) fails = true;
            if (is<Protect>(operation)) {
                if (fails && operation.handler !== null && block === outline.inside(owner)) {
                    this.handlers.set(owner.position, 1);
                    this.waits.set(wait.position, 1);
                    this.needed = true;
                }
                if (operation.finalizer !== null) fails = true;
            }
            block = outline.spot(owner).block;
        }
    }

    declare(this: mut<Closing>, frame: mut<Frame>): void {
        if (!this.needed) return;
        const binding = frame.link.tree.bindings.add(new Binding("closing"));
        const value = frame.link.tree.expressions.add(new TruthLiteral(false));
        frame.statement(new Variable(binding, value));
        this.closing = binding;
    }

    private set(frame: mut<Frame>, value: boolean): void {
        const row = this.assignment(frame, value);
        frame.include(row);
    }

    private assignment(frame: mut<Frame>, value: boolean): Id<Statement> {
        const binding = this.closing;
        if (binding === null) throw new Error("The body has no such variable");
        const target = reference(frame.link.tree, binding);
        const next = frame.link.tree.expressions.add(new TruthLiteral(value));
        const row = frame.link.tree.expressions.add(new Assign(target, next));
        return frame.link.tree.addStatement(new Evaluate(row));
    }

    // Whether the operation has to say that it waits.
    marks(wait: OperationId): boolean { return this.waits.at(wait.position) !== 0; }

    // Nobody can make a `yield` of a sequence fail.
    give(frame: mut<Frame>, value: ExpressionId): void {
        this.set(frame, true);
        const row = frame.link.tree.expressions.add(new YieldValue(value));
        frame.statement(new Evaluate(row));
        this.set(frame, false);
    }

    // The value of a task that is awaited. If the task fails, the body is not closed.
    receive(frame: mut<Frame>, task: ExpressionId): ExpressionId {
        const result = frame.link.tree.bindings.add(new Binding(null));
        frame.statement(new Variable(result, null));
        frame.settle(result);
        this.set(frame, true);
        const target = reference(frame.link.tree, result);
        const value = frame.link.tree.expressions.add(new YieldValue(task));
        const store = frame.link.tree.expressions.add(new Assign(target, value));
        const body = one(frame, new Evaluate(store));
        const error = frame.link.tree.bindings.add(new Binding("error"));
        const thrown = reference(frame.link.tree, error);
        let caught = new IdList<Statement>();
        caught.append(this.assignment(frame, false));
        caught.append(frame.link.tree.addStatement(new Raise(thrown)));
        const handler = frame.link.tree.block(caught);
        const inside = frame.link.tree.block(body);
        frame.statement(new Guarded(inside, new Caught(error, handler, null)));
        this.set(frame, false);
        return reference(frame.link.tree, result);
    }

    // The first statement of a handler: if (closing) throw error;
    pass(frame: mut<Frame>, protect: OperationId, error: Id<Binding>): void {
        const binding = this.closing;
        if (binding === null || this.handlers.at(protect.position) === 0) return;
        const test = reference(frame.link.tree, binding);
        const thrown = reference(frame.link.tree, error);
        const inside = one(frame, new Raise(thrown));
        const block = frame.link.tree.block(inside);
        frame.statement(new If(test, block, null));
    }
}

function one(frame: mut<Frame>, statement: Statement): IdList<Statement> {
    let result = new IdList<Statement>();
    result.append(frame.link.tree.addStatement(statement));
    return move(result);
}

// Whether a release of the scope can fail when the body is closed at this operation.
function closeThrows(code: Verified, releasing: Releasing, exits: Exits, wait: OperationId, scope: Scope): boolean {
    let next = exits.first(wait);
    while (next !== null) {
        const exit = code.facts.exits.at(next);
        next = exits.after(next);
        if (exit.scope.same(scope.mark) && exit.edge.way.same(wayClosed) && listThrows(code, releasing, exit.releases)) return true;
    }
    return false;
}
