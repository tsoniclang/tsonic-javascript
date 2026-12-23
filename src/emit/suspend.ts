import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Await, type Control, Start, Yield } from "@core/control";
import { wayClosed } from "@core/edge";
import type { OperationId, OperationRow } from "@core/operation";
import type { Slot } from "@core/slot";
import { asyncSequenceForm, type BodyForm, sequenceForm, taskForm } from "@core/function";
import { Error, type ImplicitlyCopyable, is, type mut, type uint32 } from "@platform/core";
import { runtimeItem, runtimeStartSequence, runtimeStartTask } from "../runtime/catalog.js";
import { Binding } from "../tree/binding.js";
import type { Block } from "../tree/block.js";
import { Anonymous, type Expression, YieldValue } from "../tree/expression.js";
import { generatorRoutine, plainRoutine, Routine, type RoutineForm } from "../tree/routine.js";
import { Constant, Evaluate, Return, type Statement } from "../tree/statement.js";
import type { Closing } from "./closing.js";
import type { Exits } from "./exits.js";
import { create, type ExpressionId, invoke, member, nothing, reference } from "./expression.js";
import type { Frame } from "./frame.js";
import type { Homes } from "./homes.js";
import type { Link } from "./link.js";
import { incoming, Stored } from "./place.js";
import { releaser } from "./release.js";
import { give } from "./result.js";
import type { Source } from "./source.js";

// A function of the output: what is written after `function`.
export class Written implements ImplicitlyCopyable {
    readonly form: RoutineForm;
    readonly routine: Routine;

    constructor(form: RoutineForm, routine: Routine) {
        this.form = form;
        this.routine = routine;
    }
}

// Whether a sequence that is closed before its first request has something to release. Then its body begins with a `yield`.
function prepared(source: Source, exits: Exits): boolean {
    for (let position: uint32 = 0; position < source.code.body.rows.operations.count(); position += 1) {
        const id = new Id<OperationRow>(position);
        if (is<Start>(source.code.body.rows.operations.at(id).operation)) return starts(source, exits, id);
    }
    return false;
}

function starts(source: Source, exits: Exits, id: OperationId): boolean {
    let next = exits.first(id);
    while (next !== null) {
        if (exits.matters(next) && source.code.facts.exits.at(next).edge.way.same(wayClosed)) return true;
        next = exits.after(next);
    }
    return false;
}

export function waits(operation: Control): boolean { return is<Start>(operation) || is<Await>(operation) || is<Yield>(operation); }

// The function that contains `Start`, `Await` or `Yield` is a generator.
export function start(frame: mut<Frame>, source: Source, exits: Exits, id: OperationId): void {
    if (starts(source, exits, id)) wait(frame, null);
}

export function suspend(frame: mut<Frame>, source: Source, homes: Homes, closing: Closing, id: OperationId): void {
    const operation = source.code.body.rows.operations.at(id).operation;
    if (is<Yield>(operation)) {
        const own = incoming(frame, source, operation.value, null).value;
        const value = source.form.same(asyncSequenceForm) ? itemOf(frame.link, own) : own;
        if (closing.marks(id)) closing.give(frame, value);
        else wait(frame, value);
    } else if (is<Await>(operation)) {
        const task = incoming(frame, source, operation.task, null).value;
        const result = operation.result;
        const used = result !== null && homes.read(result);
        if (!used && !closing.marks(id)) {
            wait(frame, task);
            return;
        }
        const value = closing.marks(id) ? closing.receive(frame, task) : frame.link.tree.expressions.add(new YieldValue(task));
        if (result === null || !used) return;
        give(frame, source, homes, result, new Stored(value, null));
    } else throw new Error("Expected an operation that waits");
}

// new Item(value), so that an item cannot be taken for a task
function itemOf(link: mut<Link>, value: ExpressionId): ExpressionId {
    const binding = link.runtime(runtimeItem);
    const callee = reference(link.tree, binding);
    let inputs = new IdList<Expression>();
    inputs.append(value);
    return create(link.tree, callee, inputs);
}

// The next item of a sequence. An async one is waited for.
export function request(frame: mut<Frame>, closing: Closing, id: OperationId, sequence: ExpressionId, waiting: boolean): ExpressionId {
    const callee = member(frame.link.tree, sequence, "next");
    const call = invoke(frame.link.tree, callee, new IdList<Expression>());
    if (!waiting) return call;
    return closing.marks(id) ? closing.receive(frame, call) : frame.link.tree.expressions.add(new YieldValue(call));
}

function wait(frame: mut<Frame>, value: ExpressionId | null): void {
    const row = frame.link.tree.expressions.add(new YieldValue(value));
    frame.statement(new Evaluate(row));
}

// function* () { … }()
function generator(link: mut<Link>, body: Block): ExpressionId {
    const none = link.tree.bindings.run(new IdList<Binding>());
    const callee = link.tree.expressions.add(new Anonymous(generatorRoutine, new Routine(none, body)));
    return invoke(link.tree, callee, new IdList<Expression>());
}

// return startTask(function* () { … }(), release);
function taskOf(link: mut<Link>, source: Source, body: Block): Block {
    const result = source.code.body.result;
    const release = result === null ? nothing(link.tree) : releaser(link, source.program, source.layout, result.type);
    let inputs = new IdList<Expression>();
    inputs.append(generator(link, body));
    inputs.append(release);
    const callee = link.runtime(runtimeStartTask);
    const target = reference(link.tree, callee);
    const task = invoke(link.tree, target, inputs);
    return returning(link, task);
}

// The function that releases an item, or `null` if it needs none.
function itemReleaser(link: mut<Link>, source: Source): ExpressionId {
    for (let position: uint32 = 0; position < source.code.body.rows.operations.count(); position += 1) {
        const operation = source.code.body.rows.operations.at(new Id<OperationRow>(position)).operation;
        if (!is<Yield>(operation)) continue;
        const value = operation.value;
        // A constant has nothing to release, but another item can have.
        if (is<Id<Slot>>(value)) return releaser(link, source.program, source.layout, source.slot(value).type);
    }
    return nothing(link.tree);
}

// return startSequence(sequence, release);
function started(link: mut<Link>, source: Source, sequence: ExpressionId): ExpressionId {
    let inputs = new IdList<Expression>();
    inputs.append(sequence);
    inputs.append(itemReleaser(link, source));
    return link.invoke(runtimeStartSequence, inputs);
}

function returning(link: mut<Link>, value: ExpressionId): Block {
    let statements = new IdList<Statement>();
    statements.append(link.tree.addStatement(new Return(value)));
    return link.tree.block(statements);
}

// const sequence = function* () { … }(); sequence.next(); return sequence;
function sequenceOf(link: mut<Link>, source: Source, body: Block): Block {
    const value = generator(link, body);
    const binding = link.tree.bindings.add(new Binding("sequence"));
    const sequence = reference(link.tree, binding);
    const next = member(link.tree, sequence, "next");
    const first = invoke(link.tree, next, new IdList<Expression>());
    let statements = new IdList<Statement>();
    statements.append(link.tree.addStatement(new Constant(binding, value)));
    statements.append(link.tree.addStatement(new Evaluate(first)));
    const result = source.form.same(asyncSequenceForm) ? started(link, source, sequence) : sequence;
    statements.append(link.tree.addStatement(new Return(result)));
    return link.tree.block(statements);
}

// The function around a complete body.
export function around(link: mut<Link>, source: Source, exits: Exits, routine: Routine): Written {
    const form: BodyForm = source.form;
    if (form.same(taskForm)) return new Written(plainRoutine, new Routine(routine.parameters, taskOf(link, source, routine.body)));
    const waiting = form.same(asyncSequenceForm);
    if (!form.same(sequenceForm) && !waiting) return new Written(plainRoutine, routine);
    if (prepared(source, exits)) return new Written(plainRoutine, new Routine(routine.parameters, sequenceOf(link, source, routine.body)));
    if (!waiting) return new Written(generatorRoutine, routine);
    const frame = generator(link, routine.body);
    const sequence = started(link, source, frame);
    return new Written(plainRoutine, new Routine(routine.parameters, returning(link, sequence)));
}
