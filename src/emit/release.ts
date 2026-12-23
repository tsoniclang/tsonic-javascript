import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Uint32Vector } from "@base/uint32-vector";
import type { InstanceId } from "@core/key";
import { ByArm, ByFlag, Either, Release, type ReleaseStep } from "@core/release";
import { libraryGuard, librarySequence, libraryShared, libraryTask } from "@names/standard";
import { type Cleanup, FieldPart } from "@core/layout";
import type { Program } from "@program/program";
import type { TypeId } from "@types/type-rows";
import { is, move, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import type { Layout } from "../layout/layout.js";
import { typeAfter } from "../layout/place.js";
import { ArrayShape, ClassShape, FunctionShape, ResourceShape, UnionShape, ViewShape } from "../layout/shape.js";
import { runtimeUnlock } from "../runtime/catalog.js";
import { Binding } from "../tree/binding.js";
import { Assign, Element, type Expression } from "../tree/expression.js";
import { keywordEmpty, keywordNull, TruthLiteral } from "../tree/literal.js";
import { FunctionItem } from "../tree/module.js";
import { operatorNotEqual, operatorOr, operatorSubtract } from "../tree/operator.js";
import { plainRoutine, Routine } from "../tree/routine.js";
import { Constant, Evaluate, Finalized, If, Protect, Repeat, type Statement, Variable } from "../tree/statement.js";
import type { Tree } from "../tree/tree.js";
import { binary, type ExpressionId, integer, invoke, invoke1, list, member, nothing, reference } from "./expression.js";
import type { Flags } from "./flags.js";
import type { Frame } from "./frame.js";
import type { Link } from "./link.js";
import { placeValue } from "./place.js";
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
    return whether(tree, test, inside);
}

function whether(tree: mut<Tree>, test: ExpressionId, inside: IdList<Statement>): If {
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

// `clears` is true if the flag has to be cleared, because something can read it afterwards.
function release(frame: mut<Frame>, source: Source, flags: Flags, step: Release, clears: boolean): Statement {
    const value = placeValue(frame, source, step.place);
    const call = released(frame.link, source.program, source.layout, step.type, value);
    const condition = step.when;
    if (is<ByFlag>(condition)) {
        const test = flags.value(frame.link.tree, condition.flag);
        let inside = new IdList<Statement>();
        if (clears) {
            const no = frame.link.tree.expressions.add(new TruthLiteral(false));
            const cleared = frame.link.tree.expressions.add(new Assign(test, no));
            inside.append(frame.link.tree.addStatement(new Evaluate(cleared)));
        }
        inside.append(frame.link.tree.addStatement(new Evaluate(call)));
        return whether(frame.link.tree, test, inside);
    }
    if (!is<ByArm>(condition)) return new Evaluate(call);
    const test = owned(frame, source, condition);
    return when(frame.link.tree, test, call);
}

// One release of an exit as a statement.
export function releaseStep(frame: mut<Frame>, source: Source, flags: Flags, id: Id<ReleaseStep>): Id<Statement> {
    const row = written(frame, source, flags, id, true);
    return frame.link.tree.addStatement(row);
}

function written(frame: mut<Frame>, source: Source, flags: Flags, id: Id<ReleaseStep>, leaves: boolean): Statement {
    const step = source.code.facts.releases.at(id);
    if (is<Release>(step)) return release(frame, source, flags, step, leaves && flags.readAgain(id));
    return either(frame, source, flags, step, leaves);
}

// The releases, each in one statement. `leaves` is true if they belong to an exit, and false before a write.
export function releaseSteps(frame: mut<Frame>, source: Source, flags: Flags, steps: IdList<ReleaseStep>, leaves: boolean): IdList<Statement> {
    let chain = new Chain();
    for (let position: uint32 = 0; position < steps.count(); position += 1) {
        const row = written(frame, source, flags, steps.at(position), leaves);
        chain.add(frame.link.tree, row, source.releases.fails(steps.at(position)));
    }
    return chain.finish(frame.link.tree);
}

// The same for a list by its number.
export function releaseList(frame: mut<Frame>, source: Source, flags: Flags, list: uint32, leaves: boolean): IdList<Statement> {
    const steps = source.releases.all(list);
    return releaseSteps(frame, source, flags, steps, leaves);
}

function either(frame: mut<Frame>, source: Source, flags: Flags, step: Either, leaves: boolean): Statement {
    const test = flags.value(frame.link.tree, step.flag);
    const first = source.releases.of(step.first);
    const second = source.releases.of(step.second);
    const yes = releaseList(frame, source, flags, first, leaves);
    const no = releaseList(frame, source, flags, second, leaves);
    const left = frame.link.tree.block(yes);
    const right = frame.link.tree.block(no);
    return new If(test, left, right);
}
