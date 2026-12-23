import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Uint32Vector } from "@base/uint32-vector";
import type { InstanceId } from "@core/key";
import { ByFlag, Either, Release, type ReleaseStep } from "@core/release";
import { libraryAsyncSequence, libraryGuard, type Library, librarySequence, libraryShared, libraryTask } from "@names/standard";
import { type Cleanup, FieldPart } from "@core/layout";
import type { Program } from "@program/program";
import type { TypeId } from "@types/type-rows";
import { Error, is, move, type mut, type uint32 } from "@platform/core";
import type { Layout } from "../layout/layout.js";
import { ArrayShape, ObjectShape, FunctionShape, ListShape, MapShape, ResourceShape, UnionShape, ViewShape } from "../layout/shape.js";
import { runtimeClearMap, runtimeCutList, runtimeUnlock } from "../runtime/catalog.js";
import { Binding } from "../tree/binding.js";
import { Assign, Element, type Expression } from "../tree/expression.js";
import { keywordEmpty, keywordNull, TruthLiteral } from "../tree/literal.js";
import { FunctionItem } from "../tree/module.js";
import { operatorNotEqual } from "../tree/operator.js";
import { plainRoutine, Routine } from "../tree/routine.js";
import { Constant, Evaluate, Finalized, If, Protect, Repeat, type Statement } from "../tree/statement.js";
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

// The method that closes a task or a sequence, or null for another resource.
function closing(library: Library): string | null {
    if (library.same(libraryTask) || library.same(libraryAsyncSequence)) return "close";
    return library.same(librarySequence) ? "return" : null;
}

// The call that releases one value.
export function released(link: mut<Link>, program: Program, layout: Layout, type: TypeId, value: ExpressionId): ExpressionId {
    const shape = layout.shapes.at(type);
    if (is<ResourceShape>(shape)) {
        const name = closing(shape.library);
        if (name !== null) return method(link.tree, value, name);
    }
    const callee = releaser(link, program, layout, type);
    return invoke1(link.tree, callee, value);
}

// The function that releases a value of the type, or `null`.
export function releaser(link: mut<Link>, program: Program, layout: Layout, type: TypeId): ExpressionId {
    if (!layout.releasing.has(type)) return nothing(link.tree);
    const shape = layout.shapes.at(type);
    if (is<ObjectShape>(shape)) {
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
    if (!is<ObjectShape>(shape)) throw new Error("Expected a class");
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
        chain.add(link.tree, new Evaluate(call), layout.releasing.hookThrows(type));
    }
    for (let position: uint32 = 0; position < cleanup.parts.count; position += 1) {
        const part = program.rows.parts.at(program.rows.pool.at(cleanup.parts, position));
        if (!is<FieldPart>(part) || !layout.releasing.has(part.type)) continue;
        const field = program.rows.fields.at(program.rows.pool.at(shape.fields, part.position));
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

// The last element first. Each one is taken out before its release, so nothing can release it again. The runtime goes on
// after an error.
function releaseElements(link: mut<Link>, program: Program, layout: Layout, element: TypeId, value: ExpressionId): IdList<Statement> {
    const zero = integer(link.tree, 0);
    if (layout.releasing.throws(element)) {
        const action = releaser(link, program, layout, element);
        let inputs = new IdList<Expression>();
        inputs.append(value);
        inputs.append(zero);
        inputs.append(action);
        const all = link.invoke(runtimeCutList, inputs);
        return one(link.tree, new Evaluate(all));
    }
    const count = member(link.tree, value, "length");
    const test = binary(link.tree, operatorNotEqual, count, zero);
    const last = method(link.tree, value, "pop");
    const call = released(link, program, layout, element, last);
    const inside = one(link.tree, new Evaluate(call));
    const body = link.tree.block(inside);
    return one(link.tree, new Repeat(null, test, null, body));
}

// clearMap(map, release): the values from the last to the first, also after an error.
export function emptied(link: mut<Link>, program: Program, layout: Layout, shape: MapShape, value: ExpressionId): ExpressionId {
    const inside = shape.value;
    if (inside === null) throw new Error("A set has nothing to release");
    let inputs = new IdList<Expression>();
    inputs.append(value);
    inputs.append(releaser(link, program, layout, inside));
    return link.invoke(runtimeClearMap, inputs);
}

// unlock(guard, store) writes the value back and lets the next one in.
function releaseGuard(link: mut<Link>, shape: ResourceShape, value: ExpressionId): IdList<Statement> {
    const payload = shape.payload;
    if (payload === null) throw new Error("A guard without a value");
    const store = link.store(payload);
    let inputs = new IdList<Expression>();
    inputs.append(value);
    inputs.append(reference(link.tree, store));
    const call = link.invoke(runtimeUnlock, inputs);
    return one(link.tree, new Evaluate(call));
}

function releaseResource(link: mut<Link>, program: Program, layout: Layout, type: TypeId, value: ExpressionId): IdList<Statement> {
    const shape = layout.shapes.at(type);
    if (!is<ResourceShape>(shape)) throw new Error("Expected a resource");
    if (shape.library.same(libraryGuard)) return releaseGuard(link, shape, value);
    const name = closing(shape.library);
    if (name !== null) {
        const call = method(link.tree, value, name);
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

// A closure has the function only if it owns something, an interface value only if its class does.
function releaseHidden(link: mut<Link>, layout: Layout, type: TypeId, value: ExpressionId, view: boolean): IdList<Statement> {
    const callee = member(link.tree, value, "release");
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
    if (is<ObjectShape>(shape)) statements = releaseClass(link, program, layout, type, value);
    else if (is<UnionShape>(shape)) statements = releaseUnion(link, program, layout, type, value);
    else if (is<ArrayShape>(shape)) statements = releaseElements(link, program, layout, shape.element, value);
    else if (is<ListShape>(shape)) statements = releaseElements(link, program, layout, shape.element, value);
    else if (is<MapShape>(shape)) {
        const all = emptied(link, program, layout, shape, value);
        statements = one(link.tree, new Evaluate(all));
    } else if (is<ResourceShape>(shape)) statements = releaseResource(link, program, layout, type, value);
    else if (is<ViewShape>(shape) || is<FunctionShape>(shape)) statements = releaseHidden(link, layout, type, value, is<ViewShape>(shape));
    else throw new Error("A type without a release");
    const body = link.tree.block(statements);
    let inputs = new IdList<Binding>();
    inputs.append(input);
    const parameters = link.tree.bindings.run(inputs);
    const binding = link.release(type);
    link.item(new FunctionItem(binding, plainRoutine, new Routine(parameters, body)));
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
    return new Evaluate(call);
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
