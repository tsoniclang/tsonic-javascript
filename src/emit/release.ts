import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Uint32Vector } from "@base/uint32-vector";
import { wayClosed, wayCompleted, type EdgeWay, wayFailed, wayReleased } from "@core/edge";
import type { InstanceId } from "@core/key";
import type { ScopeId } from "@core/marks";
import type { OperationId } from "@core/operation";
import { ByArm, ByFlag, Either, type Flag, type FlagChange, type FlagId, Release, type ReleaseStep } from "@core/release";
import type { Run } from "@core/run";
import { libraryGuard, librarySequence, libraryShared, libraryTask } from "@names/standard";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import { type Cleanup, FieldPart } from "@core/layout";
import type { Program } from "@program/program";
import type { TypeId } from "@types/type-rows";
import { type ImplicitlyCopyable, is, move, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import type { Layout } from "../layout/layout.js";
import { typeAfter } from "../layout/place.js";
import { ArrayShape, ClassShape, FunctionShape, ResourceShape, UnionShape, ViewShape } from "../layout/shape.js";
import { runtimeUnlock } from "../runtime/catalog.js";
import { Binding } from "../tree/binding.js";
import { Assign, Choice, Element, type Expression } from "../tree/expression.js";
import { keywordEmpty, keywordNull, TruthLiteral } from "../tree/literal.js";
import { FunctionItem } from "../tree/module.js";
import { operatorNotEqual, operatorOr, operatorSubtract } from "../tree/operator.js";
import { plainRoutine, Routine } from "../tree/routine.js";
import { Constant, Evaluate, Finalized, If, Protect, Repeat, type Statement, Variable } from "../tree/statement.js";
import type { Tree } from "../tree/tree.js";
import { binary, type ExpressionId, integer, invoke, invoke1, list, member, nothing, reference } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Link } from "./link.js";
import { placeValue } from "./place.js";
import { active as does, activeSteps, stepThrows } from "./exits.js";
import { leave } from "./shared.js";
import type { Source } from "./source.js";
import { active } from "./union.js";
import { viewed } from "./view.js";

// Statements of which some can throw. The others run in any case.
export class Chain {
    private statements: IdList<Statement>;
    private throwing: Uint32Vector;

    constructor() {
        this.statements = new IdList<Statement>();
        this.throwing = new Uint32Vector(0xffff_ffff);
    }

    add(this: mut<Chain>, tree: mut<Tree>, statement: Statement, throws: boolean): void {
        this.statements.append(tree.addStatement(statement));
        this.throwing.append(throws ? 1 : 0);
    }

    include(this: mut<Chain>, statement: Id<Statement>, throws: boolean): void {
        this.statements.append(statement);
        this.throwing.append(throws ? 1 : 0);
    }

    finish(tree: mut<Tree>): IdList<Statement> {
        let rest = new IdList<Statement>();
        // The statements after the last one that can throw, in reverse order.
        for (let position = this.statements.count(); position > 0; position -= 1) {
            const next = this.statements.at(position - 1);
            if (this.throwing.at(position - 1) !== 0 && rest.count() !== 0) {
                rest.reverse();
                const after = tree.block(rest);
                let one = new IdList<Statement>();
                one.append(next);
                const body = tree.block(one);
                rest.clear();
                rest.append(tree.addStatement(new Protect(body, new Finalized(after))));
            } else rest.append(next);
        }
        rest.reverse();
        return move(rest);
    }
}

function cleanupOf(program: Program, type: TypeId): Cleanup {
    const cleanup = program.rows.cleanup(type);
    if (cleanup === null) throw new Error("A release of a type without a cleanup");
    return cleanup;
}

function method(tree: mut<Tree>, value: ExpressionId, name: string): ExpressionId {
    const callee = member(tree, value, name);
    return invoke(tree, callee, new IdList<Expression>());
}

// The call that releases one value.
export function released(link: mut<Link>, program: Program, layout: Layout, type: TypeId, value: ExpressionId): ExpressionId {
    const shape = layout.shapes.at(type);
    if (is<ResourceShape>(shape)) {
        if (shape.library.same(libraryTask)) return method(link.tree, value, "close");
        if (shape.library.same(librarySequence)) return method(link.tree, value, "return");
    }
    const callee = releaser(link, program, layout, type);
    return invoke1(link.tree, callee, value);
}

// The function that releases a value of the type, or `null`.
export function releaser(link: mut<Link>, program: Program, layout: Layout, type: TypeId): ExpressionId {
    if (!layout.releasing.has(type)) return nothing(link.tree);
    const shape = layout.shapes.at(type);
    if (is<ClassShape>(shape)) {
        const cleanup = cleanupOf(program, type);
        const hook = cleanup.hook;
        if (hook !== null && !partsMatter(program, layout, cleanup) && !boxes(program, layout, hook)) {
            const binding = link.instance(program, hook);
            return reference(link.tree, binding);
        }
    }
    const own = link.release(type);
    return reference(link.tree, own);
}

// Whether the hook takes the address of the object. It has the object as its only input.
function boxes(program: Program, layout: Layout, hook: InstanceId): boolean {
    const node = layout.loans.input(program, layout.bodies, hook, 0);
    return node !== null && layout.loans.addressed(node);
}

// Whether the address has a key that is passed.
function keyed(program: Program, layout: Layout, hook: InstanceId): boolean {
    const node = layout.loans.input(program, layout.bodies, hook, 0);
    return node !== null && layout.loans.key(node) === null;
}

function partsMatter(program: Program, layout: Layout, cleanup: Cleanup): boolean {
    for (let position: uint32 = 0; position < cleanup.parts.count; position += 1) {
        const part = program.rows.parts.at(program.rows.pool.at(cleanup.parts, position));
        if (is<FieldPart>(part) && layout.releasing.has(part.type)) return true;
    }
    return false;
}

function one(tree: mut<Tree>, statement: Statement): IdList<Statement> {
    let result = new IdList<Statement>();
    result.append(tree.addStatement(statement));
    return move(result);
}

function when(tree: mut<Tree>, test: ExpressionId, action: ExpressionId): If {
    const inside = one(tree, new Evaluate(action));
    const block = tree.block(inside);
    return new If(test, block, null);
}

// Puts the object into an array for the hook, and gives the binding of the array.
function boxed(link: mut<Link>, chain: mut<Chain>, value: ExpressionId): ExpressionId {
    let items = new IdList<Expression>();
    items.append(value);
    const array = list(link.tree, items);
    const binding = link.tree.bindings.add(new Binding("box"));
    chain.add(link.tree, new Constant(binding, array), false);
    return reference(link.tree, binding);
}

// The hook, then the fields in the order of the cleanup.
function releaseClass(link: mut<Link>, program: Program, layout: Layout, type: TypeId, value: ExpressionId): IdList<Statement> {
    const cleanup = cleanupOf(program, type);
    const shape = layout.shapes.at(type);
    if (!is<ClassShape>(shape)) throw new Error("Expected a class");
    let chain = new Chain();
    const hook = cleanup.hook;
    let object = value;
    if (hook !== null) {
        const binding = link.instance(program, hook);
        const callee = reference(link.tree, binding);
        let inputs = new IdList<Expression>();
        if (boxes(program, layout, hook)) {
            const box = boxed(link, chain, value);
            const zero = integer(link.tree, 0);
            inputs.append(box);
            if (keyed(program, layout, hook)) inputs.append(zero);
            object = link.tree.expressions.add(new Element(box, zero));
        } else inputs.append(value);
        const call = invoke(link.tree, callee, inputs);
        chain.add(link.tree, new Evaluate(call), false);
    }
    for (let position: uint32 = 0; position < cleanup.parts.count; position += 1) {
        const part = program.rows.parts.at(program.rows.pool.at(cleanup.parts, position));
        if (!is<FieldPart>(part) || !layout.releasing.has(part.type)) continue;
        const field = program.rows.fields.at(program.rows.pool.at(shape.layout.fields, part.position));
        const inside = member(link.tree, object, field.name);
        const call = released(link, program, layout, part.type, inside);
        chain.add(link.tree, new Evaluate(call), layout.releasing.throws(part.type));
    }
    return chain.finish(link.tree);
}

function releaseUnion(link: mut<Link>, program: Program, layout: Layout, type: TypeId, value: ExpressionId): IdList<Statement> {
    let result = new IdList<Statement>();
    for (let position: uint32 = 0; position < program.types.alternativeCount(type); position += 1) {
        const arm = program.types.alternative(type, position);
        if (!layout.releasing.has(arm)) continue;
        const test = active(link.tree, layout, type, value, arm);
        const inside = layout.shapes.tagged(type) ? member(link.tree, value, "value") : value;
        const call = released(link, program, layout, arm, inside);
        const statement = when(link.tree, test, call);
        result.append(link.tree.addStatement(statement));
    }
    return move(result);
}

// The last element first. If one of them throws, the others are released by the next round of a loop in `finally`.
function releaseArray(link: mut<Link>, program: Program, layout: Layout, shape: ArrayShape, value: ExpressionId): IdList<Statement> {
    if (layout.releasing.throws(shape.element)) return releaseElements(link, program, layout, shape, value);
    const position = link.tree.bindings.add(new Binding("position"));
    const start = integer(link.tree, shape.length);
    let result = one(link.tree, new Variable(position, start));
    const counter = reference(link.tree, position);
    const zero = integer(link.tree, 0);
    const test = binary(link.tree, operatorNotEqual, counter, zero);
    const unit = integer(link.tree, 1);
    const next = binary(link.tree, operatorSubtract, counter, unit);
    const step = link.tree.expressions.add(new Assign(counter, next));
    let inside = one(link.tree, new Evaluate(step));
    const element = link.tree.expressions.add(new Element(value, counter));
    const call = released(link, program, layout, shape.element, element);
    inside.append(link.tree.addStatement(new Evaluate(call)));
    const body = link.tree.block(inside);
    const statement = new Repeat(null, test, null, body);
    result.append(link.tree.addStatement(statement));
    return move(result);
}

// Each element in a statement of its own, so that the rest can be in a `finally`.
function releaseElements(link: mut<Link>, program: Program, layout: Layout, shape: ArrayShape, value: ExpressionId): IdList<Statement> {
    let chain = new Chain();
    for (let position = shape.length; position > 0; position -= 1) {
        const index = integer(link.tree, position - 1);
        const element = link.tree.expressions.add(new Element(value, index));
        const call = released(link, program, layout, shape.element, element);
        chain.add(link.tree, new Evaluate(call), true);
    }
    return chain.finish(link.tree);
}

// unlock(guard, store) writes the value back and lets the next one in.
function releaseGuard(link: mut<Link>, shape: ResourceShape, value: ExpressionId): IdList<Statement> {
    const payload = shape.payload;
    if (payload === null) throw new Error("A guard without a value");
    const store = link.store(payload);
    const unlock = link.runtime(runtimeUnlock);
    const callee = reference(link.tree, unlock);
    let inputs = new IdList<Expression>();
    inputs.append(value);
    inputs.append(reference(link.tree, store));
    const call = invoke(link.tree, callee, inputs);
    return one(link.tree, new Evaluate(call));
}

function releaseResource(link: mut<Link>, program: Program, layout: Layout, type: TypeId, value: ExpressionId): IdList<Statement> {
    const shape = layout.shapes.at(type);
    if (!is<ResourceShape>(shape)) throw new Error("Expected a resource");
    if (shape.library.same(libraryGuard)) return releaseGuard(link, shape, value);
    if (shape.library.same(libraryTask) || shape.library.same(librarySequence)) {
        const call = method(link.tree, value, shape.library.same(libraryTask) ? "close" : "return");
        return one(link.tree, new Evaluate(call));
    }
    if (!shape.library.same(libraryShared)) throw new Error("A resource without a release");
    const last = leave(link, layout, type, value);
    const payload = shape.payload;
    if (payload === null || !layout.releasing.has(payload)) return one(link.tree, new Evaluate(last));
    const inside = member(link.tree, value, "value");
    const call = released(link, program, layout, payload, inside);
    const row = when(link.tree, last, call);
    return one(link.tree, row);
}

// A closure has the function only if it owns something, a table only if its class does.
function releaseHidden(link: mut<Link>, layout: Layout, type: TypeId, value: ExpressionId, view: boolean): IdList<Statement> {
    const holder = view ? member(link.tree, value, "table") : value;
    const callee = member(link.tree, holder, "release");
    const missing = view ? link.tree.expressions.add(keywordNull) : link.tree.expressions.add(keywordEmpty);
    const test = binary(link.tree, operatorNotEqual, callee, missing);
    let inputs = new IdList<Expression>();
    if (view) inputs.append(viewed(link.tree, layout, type, value));
    const call = invoke(link.tree, callee, inputs);
    const row = when(link.tree, test, call);
    return one(link.tree, row);
}

// Writes the release function of a type.
export function writeRelease(link: mut<Link>, program: Program, layout: Layout, type: TypeId): void {
    const input = link.tree.bindings.add(new Binding("value"));
    const value = reference(link.tree, input);
    const shape = layout.shapes.at(type);
    let statements = new IdList<Statement>();
    if (is<ClassShape>(shape)) statements = releaseClass(link, program, layout, type, value);
    else if (is<UnionShape>(shape)) statements = releaseUnion(link, program, layout, type, value);
    else if (is<ArrayShape>(shape)) statements = releaseArray(link, program, layout, shape, value);
    else if (is<ResourceShape>(shape)) statements = releaseResource(link, program, layout, type, value);
    else if (is<ViewShape>(shape) || is<FunctionShape>(shape)) statements = releaseHidden(link, layout, type, value, is<ViewShape>(shape));
    else throw new Error("A type without a release");
    const body = link.tree.block(statements);
    let inputs = new IdList<Binding>();
    inputs.append(input);
    const parameters = link.tree.bindings.run(inputs);
    const binding = link.release(type);
    link.item(new FunctionItem(binding, plainRoutine, new Routine(parameters, body)));
}

class FlagEdge implements ImplicitlyCopyable {
    readonly flag: FlagId;
    readonly way: EdgeWay;
    readonly value: boolean;
    // The flag that keeps this one as it is if it was set before the operation.
    readonly unless: FlagId | null;
    // One more than the next edge of the same operation, or zero.
    readonly next: uint32;

    constructor(flag: FlagId, way: EdgeWay, value: boolean, unless: FlagId | null, next: uint32) {
        this.unless = unless;
        this.flag = flag;
        this.way = way;
        this.value = value;
        this.next = next;
    }
}

// The variables of the flags, and the assignments on their edges.
export class Flags {
    private bindings: IdList<Binding>;
    // Whether a release of this program reads the flag. The others have no variable.
    private used: Marks;
    private edges: List<FlagEdge>;
    // For each operation one more than its first edge, or zero.
    private first: Marks;
    // What the last operation has to take back.
    private flags: IdList<Flag>;
    private values: IdList<Expression>;

    constructor(source: Source) {
        this.bindings = new IdList<Binding>();
        this.edges = createList<FlagEdge>();
        this.first = new Marks(source.code.body.rows.operations.count());
        this.flags = new IdList<Flag>();
        this.values = new IdList<Expression>();
        this.used = new Marks(source.code.facts.flags.count());
        for (let position: uint32 = 0; position < source.code.facts.releases.count(); position += 1) this.use(source, new Id<ReleaseStep>(position));
        for (let position: uint32 = 0; position < source.code.facts.flags.count(); position += 1) {
            if (this.used.at(position) === 0) continue;
            const id = new Id<Flag>(position);
            const flag = source.code.facts.flags.at(id);
            this.list(source, id, flag.set, true);
            this.list(source, id, flag.clear, false);
        }
    }

    // A flag that is read, and those that decide about its changes.
    private mark(this: mut<Flags>, source: Source, id: FlagId): void {
        if (this.used.at(id.position) !== 0) return;
        this.used.set(id.position, 1);
        const flag = source.code.facts.flags.at(id);
        this.conditions(source, flag.set);
        this.conditions(source, flag.clear);
    }

    // A flag that is named as a condition has no conditions itself.
    private conditions(this: mut<Flags>, source: Source, changes: Run<FlagChange>): void {
        for (let position: uint32 = 0; position < changes.count; position += 1) {
            const unless = source.code.facts.changes.at(source.code.facts.pool.at(changes, position)).unless;
            if (unless !== null) this.used.set(unless.position, 1);
        }
    }

    private use(this: mut<Flags>, source: Source, id: Id<ReleaseStep>): void {
        const step = source.code.facts.releases.at(id);
        if (!does(source.code, source.layout.releasing, step)) return;
        if (is<Either>(step)) {
            this.mark(source, step.flag);
            return;
        }
        const condition = step.when;
        if (is<ByFlag>(condition)) this.mark(source, condition.flag);
    }

    private list(this: mut<Flags>, source: Source, flag: FlagId, changes: Run<FlagChange>, value: boolean): void {
        for (let position: uint32 = 0; position < changes.count; position += 1) {
            const change = source.code.facts.changes.at(source.code.facts.pool.at(changes, position));
            const edge = change.edge;
            const next = this.first.at(edge.operation.position);
            appendRow(this.edges, new FlagEdge(flag, edge.way, value, change.unless, next));
            this.first.set(edge.operation.position, rowCount(this.edges));
        }
    }

    // Before anything else is written.
    name(this: mut<Flags>, frame: mut<Frame>): void {
        for (let position: uint32 = 0; position < this.used.count(); position += 1) {
            this.bindings.append(frame.link.tree.bindings.add(new Binding("flag")));
        }
    }

    // Where the scope begins. In a loop that is once in each round.
    declare(frame: mut<Frame>, source: Source, scope: ScopeId): void {
        for (let position: uint32 = 0; position < this.bindings.count(); position += 1) {
            const flag = source.code.facts.flags.at(new Id<Flag>(position));
            if (this.used.at(position) === 0 || !flag.scope.same(scope)) continue;
            const binding = this.bindings.at(position);
            const value = frame.link.tree.expressions.add(new TruthLiteral(flag.start));
            frame.statement(new Variable(binding, value));
        }
    }

    value(tree: mut<Tree>, flag: FlagId): ExpressionId { return reference(tree, this.bindings.at(flag.position)); }

    // The assignments for one way out of the operation.
    on(frame: mut<Frame>, operation: OperationId, way: EdgeWay): void {
        this.change(frame, operation, way, true);
        this.change(frame, operation, way, false);
    }

    // The changes with a condition come first, because they need the old value of the other flag.
    private change(frame: mut<Frame>, operation: OperationId, way: EdgeWay, conditional: boolean): void {
        let link = this.first.at(operation.position);
        while (link !== 0) {
            const edge = rowAt(this.edges, link - 1);
            link = edge.next;
            if (edge.way.same(way) && (edge.unless !== null) === conditional) this.set(frame, edge);
        }
    }

    private set(frame: mut<Frame>, edge: FlagEdge): void {
        const target = this.value(frame.link.tree, edge.flag);
        let value = frame.link.tree.expressions.add(new TruthLiteral(edge.value));
        const unless = edge.unless;
        if (unless !== null) {
            const other = this.value(frame.link.tree, unless);
            const old = this.value(frame.link.tree, edge.flag);
            value = frame.link.tree.expressions.add(new Choice(other, old, value));
        }
        const row = frame.link.tree.expressions.add(new Assign(target, value));
        frame.statement(new Evaluate(row));
    }

    // Before an operation that can fail or be closed. The old values are kept for `completed`.
    before(this: mut<Flags>, frame: mut<Frame>, operation: OperationId): void {
        this.flags.clear();
        this.values.clear();
        let link = this.first.at(operation.position);
        while (link !== 0) {
            const edge = rowAt(this.edges, link - 1);
            link = edge.next;
            if (!edge.way.same(wayFailed) && !edge.way.same(wayClosed)) continue;
            const binding = frame.link.tree.bindings.add(new Binding(null));
            const old = this.value(frame.link.tree, edge.flag);
            frame.statement(new Constant(binding, old));
            this.flags.append(edge.flag);
            this.values.append(reference(frame.link.tree, binding));
        }
        this.on(frame, operation, wayFailed);
        this.on(frame, operation, wayClosed);
    }

    completed(this: mut<Flags>, frame: mut<Frame>, operation: OperationId): void {
        for (let position = this.flags.count(); position > 0; position -= 1) {
            const target = this.value(frame.link.tree, this.flags.at(position - 1));
            const row = frame.link.tree.expressions.add(new Assign(target, this.values.at(position - 1)));
            frame.statement(new Evaluate(row));
        }
        this.flags.clear();
        this.values.clear();
        this.on(frame, operation, wayCompleted);
    }
}

// Whether one of these arms of the place is active.
function owned(frame: mut<Frame>, source: Source, condition: ByArm): ExpressionId {
    const place = source.place(condition.place);
    const union = typeAfter(source.code.body.rows, place, place.steps.count, source.rootType(place));
    const value = placeValue(frame, source, condition.place);
    let result = active(frame.link.tree, source.layout, union, value, source.code.facts.pool.at(condition.arms, 0));
    for (let position: uint32 = 1; position < condition.arms.count; position += 1) {
        const next = active(frame.link.tree, source.layout, union, value, source.code.facts.pool.at(condition.arms, position));
        result = binary(frame.link.tree, operatorOr, result, next);
    }
    return result;
}

function release(frame: mut<Frame>, source: Source, flags: Flags, step: Release): Statement {
    const value = placeValue(frame, source, step.place);
    const call = released(frame.link, source.program, source.layout, step.type, value);
    const condition = step.when;
    if (is<ByFlag>(condition)) {
        const test = flags.value(frame.link.tree, condition.flag);
        return when(frame.link.tree, test, call);
    }
    if (!is<ByArm>(condition)) return new Evaluate(call);
    const test = owned(frame, source, condition);
    return when(frame.link.tree, test, call);
}

// The releases, each in one statement.
export function releaseSteps(frame: mut<Frame>, source: Source, flags: Flags, steps: IdList<ReleaseStep>): IdList<Statement> {
    let chain = new Chain();
    for (let position: uint32 = 0; position < steps.count(); position += 1) {
        const step = source.code.facts.releases.at(steps.at(position));
        const throws = stepThrows(source.code, source.layout.releasing, step);
        if (is<Release>(step)) {
            const row = release(frame, source, flags, step);
            chain.add(frame.link.tree, row, throws);
        } else {
            const row = either(frame, source, flags, step);
            chain.add(frame.link.tree, row, throws);
        }
    }
    return chain.finish(frame.link.tree);
}

function either(frame: mut<Frame>, source: Source, flags: Flags, step: Either): Statement {
    const test = flags.value(frame.link.tree, step.flag);
    const first = activeSteps(source.code, source.layout.releasing, step.first);
    const second = activeSteps(source.code, source.layout.releasing, step.second);
    const yes = releaseSteps(frame, source, flags, first);
    const no = releaseSteps(frame, source, flags, second);
    const left = frame.link.tree.block(yes);
    const right = frame.link.tree.block(no);
    return new If(test, left, right);
}
