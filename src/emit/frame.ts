import type { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Uint32Vector } from "@base/uint32-vector";
import { is, type ImplicitlyCopyable, move, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import type { RuntimeFunction } from "../runtime/catalog.js";
import { Binding } from "../tree/binding.js";
import type { Block } from "../tree/block.js";
import { Element, type Expression, Reference } from "../tree/expression.js";
import { FloatLiteral, IntegerLiteral, TextLiteral, TruthLiteral, WideLiteral } from "../tree/literal.js";
import { Constant, Evaluate, If, type Statement } from "../tree/statement.js";
import { type ExpressionId, integer, invoke, list, reference, text } from "./expression.js";
import type { Link } from "./link.js";
import { Storage } from "./storage.js";

// The operation and the part of the source that a failure names.
export class FaultSite implements ImplicitlyCopyable {
    readonly operation: string;
    readonly start: uint32;
    readonly end: uint32;

    constructor(operation: string, start: uint32, end: uint32) {
        this.operation = operation;
        this.start = start;
        this.end = end;
    }
}

// The statements of one body while it is written, and the expressions that no statement has used yet.
export class Frame {
    link: mut<Link>;
    storage: Storage;
    private statements: IdList<Statement>;
    // Where the statements of each open block begin.
    private starts: Uint32Vector;
    // Where the open expressions of each open block begin.
    private bases: Uint32Vector;
    // Results of nested temporaries, in the order of their operations.
    private open: IdList<Expression>;
    // What the current operation took from the open expressions, and how much of it was read.
    private taken: IdList<Expression>;
    private read: uint32;
    // Bindings that are never assigned again.
    private constants: Marks;
    // The array in which a function returns the key of a loan.
    private keyArray: Id<Binding> | null;

    constructor(link: mut<Link>, slots: uint32) {
        this.link = link;
        this.storage = new Storage(slots);
        this.taken = new IdList<Expression>();
        this.read = 0;
        this.statements = new IdList<Statement>();
        this.starts = new Uint32Vector(0xffff_ffff);
        this.bases = new Uint32Vector(0xffff_ffff);
        this.open = new IdList<Expression>();
        this.constants = new Marks(0);
        this.keyArray = null;
    }

    // Adds an expression that a later operation takes with `take`.
    push(this: mut<Frame>, value: ExpressionId): void { this.open.append(value); }

    // An operation takes the last open expressions, and then reads them from left to right with `next`.
    take(this: mut<Frame>, count: uint32): void {
        const start = this.open.count() - count;
        this.taken.clear();
        this.read = 0;
        for (let position = start; position < this.open.count(); position += 1) {
            const value = this.open.at(position);
            this.taken.append(value);
        }
        this.open.truncate(start);
        // A block inside a `try` can use names that were given before it.
        if (start >= this.base()) return;
        const last = this.bases.count() - 1;
        this.bases.replace(last, start);
    }

    next(this: mut<Frame>): ExpressionId {
        const value = this.taken.at(this.read);
        this.read += 1;
        return value;
    }

    // Whether the value can be used twice, and later, without a difference.
    stable(value: ExpressionId): boolean {
        const row = this.link.tree.expressions.at(value);
        if (is<Reference>(row)) return this.constant(row.binding);
        return is<IntegerLiteral>(row) || is<TextLiteral>(row) || is<TruthLiteral>(row) || is<WideLiteral>(row) || is<FloatLiteral>(row);
    }

    // Whether the value means the same outside of a block that began with so many bindings.
    outlives(value: ExpressionId, bindings: uint32): boolean {
        const row = this.link.tree.expressions.at(value);
        return this.stable(value) && (!is<Reference>(row) || row.binding.position < bindings);
    }

    constant(binding: Id<Binding>): boolean {
        if (this.link.declares(binding)) return true;
        return binding.position < this.constants.count() && this.constants.at(binding.position) !== 0;
    }

    // Marks a binding that is never assigned again, for example an input that no operation writes.
    settle(this: mut<Frame>, binding: Id<Binding>): void {
        this.constants.grow(binding.position + 1);
        this.constants.set(binding.position, 1);
    }

    // Every open expression of this block is computed before what comes next.
    flush(this: mut<Frame>): void {
        const start = this.base();
        const count = this.open.count();
        if (count === start) return;
        let named = new IdList<Expression>();
        for (let position = start; position < count; position += 1) {
            const value = this.open.at(position);
            named.append(this.stable(value) ? value : this.name(value, null));
        }
        this.open.truncate(start);
        for (let position: uint32 = 0; position < named.count(); position += 1) this.open.append(named.at(position));
    }

    private base(): uint32 { return this.bases.count() === 0 ? 0 : this.bases.at(this.bases.count() - 1); }

    // The open expressions of this block.
    pending(): uint32 { return this.open.count() - this.base(); }

    // Whether this block has no statement yet.
    bare(): boolean { return this.statements.count() === this.starts.at(this.starts.count() - 1); }

    pop(this: mut<Frame>): ExpressionId { return this.open.pop(); }

    private name(this: mut<Frame>, value: ExpressionId, wanted: string | null): ExpressionId {
        const binding = this.link.tree.bindings.add(new Binding(wanted));
        this.settle(binding);
        this.append(new Constant(binding, value));
        return reference(this.link.tree, binding);
    }

    private append(this: mut<Frame>, statement: Statement): void {
        const id = this.link.tree.addStatement(statement);
        this.statements.append(id);
    }

    statement(this: mut<Frame>, statement: Statement): void {
        this.flush();
        this.append(statement);
    }

    // A statement that is in the tree already.
    include(this: mut<Frame>, statement: Id<Statement>): void {
        this.flush();
        this.statements.append(statement);
    }

    // The value under a name, so that it can be used more than once.
    keep(this: mut<Frame>, value: ExpressionId, wanted: string | null): ExpressionId {
        if (this.stable(value)) return value;
        this.flush();
        return this.name(value, wanted);
    }

    // Statements and open expressions belong to a new block until `leave`.
    enter(this: mut<Frame>): void {
        this.starts.append(this.statements.count());
        this.bases.append(this.open.count());
    }

    leave(this: mut<Frame>): IdList<Statement> {
        if (this.pending() !== 0) throw new Error("A value that nothing uses");
        this.bases.pop();
        const start = this.starts.pop();
        let inside = new IdList<Statement>();
        for (let position = start; position < this.statements.count(); position += 1) inside.append(this.statements.at(position));
        this.statements.truncate(start);
        return move(inside);
    }

    // The array for a call that returns a loan with a passed key.
    keys(this: mut<Frame>): ExpressionId {
        let known = this.keyArray;
        if (known === null) {
            known = this.link.tree.bindings.add(new Binding("keys"));
            this.keyArray = known;
            this.settle(known);
        }
        return reference(this.link.tree, known);
    }

    // The key that the last call returned. The next call replaces it.
    returnedKey(this: mut<Frame>): ExpressionId {
        const keys = this.keys();
        const zero = integer(this.link.tree, 0);
        return this.link.tree.expressions.add(new Element(keys, zero));
    }

    // The statements of a body that is complete.
    finish(this: mut<Frame>): Block {
        if (this.starts.count() !== 0 || this.open.count() !== 0) throw new Error("The body is not complete");
        const keys = this.keyArray;
        if (keys === null) return this.link.tree.block(this.statements);
        const empty = list(this.link.tree, new IdList<Expression>());
        let all = new IdList<Statement>();
        all.append(this.link.tree.addStatement(new Constant(keys, empty)));
        for (let position: uint32 = 0; position < this.statements.count(); position += 1) all.append(this.statements.at(position));
        return this.link.tree.block(all);
    }

    // if (test) failure(operation, site, start, end);
    fault(this: mut<Frame>, test: ExpressionId, failure: RuntimeFunction, site: FaultSite): void {
        this.flush();
        const call = this.failure(failure, site);
        let yes = new IdList<Statement>();
        yes.append(this.link.tree.addStatement(new Evaluate(call)));
        const block = this.link.tree.block(yes);
        this.append(new If(test, block, null));
    }

    private failure(this: mut<Frame>, failure: RuntimeFunction, site: FaultSite): ExpressionId {
        const callee = this.link.runtime(failure);
        const module = this.link.site();
        let inputs = new IdList<Expression>();
        inputs.append(text(this.link.tree, site.operation));
        inputs.append(reference(this.link.tree, module));
        inputs.append(integer(this.link.tree, site.start));
        inputs.append(integer(this.link.tree, site.end));
        const target = reference(this.link.tree, callee);
        return invoke(this.link.tree, target, inputs);
    }
}
