import { Arena } from "@base/arena";
import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Table } from "@base/table";
import { Body, BodyRows } from "@core/body";
import { ArrayBuild, Begin, Capture, ClosureBuild, Complete, InterfaceBuild } from "@core/build";
import { Call, SlotTarget, type Target, ValueTarget } from "@core/call";
import { Arithmetic, Compare, compareIdentity, Not, NumericOperation, relationEqual, relationLess, Test } from "@core/compute";
import { type Constant, ScalarConstant } from "@core/constant";
import { BreakExit, Choose, ContinueExit, Finalizer, Handler, Leave, Loop, Protect, returnExit, Scope, ThrowExit } from "@core/control";
import { Edge, type EdgeWay, wayClosed, wayCompleted, wayFailed, wayLeft, wayNo, wayReleased, wayYes } from "@core/edge";
import { Block } from "@core/block";
import type { ClosureKey, DeliveryKey, InstanceKey } from "@core/key";
import { LoopMark, ScopeMark } from "@core/marks";
import { type Operation, OperationRow } from "@core/operation";
import { Origin, roleWritten } from "@core/origin";
import { ArmStep, ElementStep, FieldStep, type Operand, Place, type Step, type Taken, TargetStep } from "@core/place";
import { CaptureSlot, InputSlot, localSlot, resultSlot, Slot, type SlotRole, SlotUse, temporarySlot } from "@core/slot";
import { Borrow, Copy, Move, Write } from "@core/transfer";
import { always, ByArm, ByFlag, type Continuation, Either, Flag, type LivePlace, Release, type ReleaseStep, ScopeExit } from "@core/release";
import type { Run } from "@core/run";
import { Facts, OperationFacts, Verified } from "@core/verified";
import type { Declaration } from "@names/declaration";
import { domainInt32, domainUInt32 } from "@names/standard";
import { Uint32Vector } from "@base/uint32-vector";
import { appendRow, createList, type List, popRow, rowAt, rowCount } from "@platform/list";
import { type NumericOperator, opAdd, opMultiply, opSubtract } from "@syntax/operators";
import { modeChecked } from "@types/operators";
import { Delivery, Entry, Module, Site } from "@program/boundary";
import { Closure, Instance, ordinaryForm } from "@program/function";
import { ClassLayout, Cleanup, type CleanupPart, Field, FieldPart } from "@program/layout";
import { Program, ProgramRows } from "@program/program";
import { CallSignature, Definition, Input } from "@program/signature";
import type { ModuleKey } from "@source/project";
import type { Node } from "@syntax/node";
import { kindAbsence, kindBoolean, kindFixedArray, kindFloat64, kindInt32, kindInt64, kindInterface, kindNominal, kindShared, kindString,
    kindTask, kindUInt8, kindVoid, type Kind } from "@types/domains";
import { Types } from "@types/formation";
import { mutablePassing, ownedPassing, ParameterList, type PassingMode, readPassing, type TypeId, type TypeRow } from "@types/type-rows";
import { NumericBits } from "@platform/bits";
import { Scalar } from "@types/value";
import { type borrow, move, type mut, type owned, type uint32 } from "tsonic/core";
import { writeBody } from "../../src/emit/body.js";
import { Frame } from "../../src/emit/frame.js";
import { writeHelpers } from "../../src/emit/helper.js";
import { Link } from "../../src/emit/link.js";
import { Source } from "../../src/emit/source.js";
import { Layout } from "../../src/layout/layout.js";
import { printModule } from "../../src/printer/module.js";
import { Export, FunctionItem } from "../../src/tree/module.js";
import { plainRoutine } from "../../src/tree/routine.js";

// Writes a program from plain numbers. A list is gathered first and taken by the next row that needs it.
// A mode is 0 for a loan to read, 1 for a loan to change and 2 for a value.
export class Builder {
    types: Types;
    rows: ProgramRows;
    typeList: IdList<TypeRow>;
    parameters: ParameterList;
    fields: IdList<Field>;
    parts: IdList<CleanupPart>;
    functions: IdList<InstanceKey>;
    declarations: uint32;

    constructor() {
        this.types = new Types();
        this.rows = new ProgramRows();
        this.typeList = new IdList<TypeRow>();
        this.parameters = new ParameterList();
        this.fields = new IdList<Field>();
        this.parts = new IdList<CleanupPart>();
        this.functions = new IdList<InstanceKey>();
        this.declarations = 0;
    }
}

function passing(mode: uint32): PassingMode {
    if (mode === 0) return readPassing;
    return mode === 1 ? mutablePassing : ownedPassing;
}

function typeAt(position: uint32): TypeId { return new Id<TypeRow>(position); }
function slotAt(position: uint32): Id<Slot> { return new Id<Slot>(position); }
function placeAt(position: uint32): Id<Place> { return new Id<Place>(position); }
function origin(): Origin { return new Origin(new Id<Node>(0), roleWritten); }
function definition(name: string): Definition { return new Definition(origin(), new Id<ModuleKey>(0), name); }

export function createBuilder(): Builder { return new Builder(); }

// Types.
function plain(builder: mut<Builder>, kind: Kind): uint32 { return builder.types.primitive(kind).position; }
export function int32(builder: mut<Builder>): uint32 { return plain(builder, kindInt32); }
export function int64(builder: mut<Builder>): uint32 { return plain(builder, kindInt64); }
export function uint8(builder: mut<Builder>): uint32 { return plain(builder, kindUInt8); }
export function float64(builder: mut<Builder>): uint32 { return plain(builder, kindFloat64); }
export function truth(builder: mut<Builder>): uint32 { return plain(builder, kindBoolean); }
export function text(builder: mut<Builder>): uint32 { return plain(builder, kindString); }
export function absence(builder: mut<Builder>): uint32 { return plain(builder, kindAbsence); }
export function nothing(builder: mut<Builder>): uint32 { return plain(builder, kindVoid); }

export function typeItem(builder: mut<Builder>, type: uint32): void { builder.typeList.append(typeAt(type)); }
export function parameter(builder: mut<Builder>, type: uint32, mode: uint32): void {
    builder.parameters.append(typeAt(type), passing(mode));
}

export function union(builder: mut<Builder>): uint32 {
    const type = builder.types.sortedUnion(builder.typeList);
    builder.typeList.clear();
    return type.position;
}

export function array(builder: mut<Builder>, element: uint32, length: uint32): uint32 {
    const size = builder.types.constant(Scalar.number(domainUInt32, new NumericBits(0, length)));
    let actuals = new IdList<TypeRow>();
    actuals.append(typeAt(element));
    actuals.append(size);
    return builder.types.library(kindFixedArray, actuals).position;
}

function resource(builder: mut<Builder>, kind: Kind, payload: uint32): uint32 {
    let actuals = new IdList<TypeRow>();
    actuals.append(typeAt(payload));
    return builder.types.library(kind, actuals).position;
}

export function shared(builder: mut<Builder>, payload: uint32): uint32 { return resource(builder, kindShared, payload); }
export function task(builder: mut<Builder>, payload: uint32): uint32 { return resource(builder, kindTask, payload); }

export function callable(builder: mut<Builder>, result: uint32): uint32 {
    const binding = builder.types.ownedBinding();
    const type = builder.types.callable(builder.parameters, typeAt(result), binding);
    builder.parameters.clear();
    return type.position;
}

function declared(builder: mut<Builder>, kind: Kind): TypeId {
    const declaration = new Id<Declaration>(builder.declarations);
    builder.declarations += 1;
    const none = new IdList<TypeRow>();
    return builder.types.nominal(declaration, none, kind);
}

export function view(builder: mut<Builder>): uint32 { return declared(builder, kindInterface).position; }

export function field(builder: mut<Builder>, name: string, type: uint32, mode: uint32): void {
    builder.fields.append(builder.rows.fields.add(new Field(origin(), name, typeAt(type), passing(mode))));
}

export function record(builder: mut<Builder>, name: string): uint32 {
    const type = declared(builder, kindNominal);
    const fields = builder.rows.pool.run(builder.fields);
    builder.fields.clear();
    builder.rows.addClass(new ClassLayout(origin(), type, name, false, fields));
    return type.position;
}

export function fieldPart(builder: mut<Builder>, position: uint32, type: uint32): void {
    builder.parts.append(builder.rows.parts.add(new FieldPart(position, typeAt(type))));
}

// `hook` is one more than the position of a function, or zero.
export function cleanup(builder: mut<Builder>, type: uint32, hook: uint32): void {
    const parts = builder.rows.pool.run(builder.parts);
    builder.parts.clear();
    builder.rows.addCleanup(new Cleanup(typeAt(type), hook === 0 ? null : new Id<InstanceKey>(hook - 1), parts));
}

// The body of one function while it is written.
export class Draft {
    code: BodyRows;
    steps: IdList<Step>;
    taken: IdList<Taken>;
    captured: IdList<Capture>;
    inputSlots: IdList<Slot>;
    captureSlots: IdList<Slot>;
    operations: IdList<OperationRow>;
    // Blocks that are written now, by the number of operations before each, and those that are complete.
    starts: Uint32Vector;
    firsts: Uint32Vector;
    counts: Uint32Vector;
    operands: List<Operand>;
    // What verify would have found out.
    facts: Facts;
    released: IdList<ReleaseStep>;
    runs: List<Run<ReleaseStep>>;
    exits: IdList<ScopeExit>;
    edges: IdList<Edge>;
    set: Run<Edge> | null;
    // For each operation one more than the run of its previous value, and whether it completes.
    previous: Uint32Vector;
    completes: Uint32Vector;

    constructor() {
        this.facts = new Facts();
        this.released = new IdList<ReleaseStep>();
        this.runs = createList<Run<ReleaseStep>>();
        this.exits = new IdList<ScopeExit>();
        this.edges = new IdList<Edge>();
        this.set = null;
        this.previous = new Uint32Vector(0xffff_ffff);
        this.completes = new Uint32Vector(0xffff_ffff);
        this.starts = new Uint32Vector(0xffff_ffff);
        this.firsts = new Uint32Vector(0xffff_ffff);
        this.counts = new Uint32Vector(0xffff_ffff);
        this.operands = createList<Operand>();
        this.code = new BodyRows();
        this.steps = new IdList<Step>();
        this.taken = new IdList<Taken>();
        this.captured = new IdList<Capture>();
        this.inputSlots = new IdList<Slot>();
        this.captureSlots = new IdList<Slot>();
        this.operations = new IdList<OperationRow>();
    }
}

export function createDraft(): Draft { return new Draft(); }

// Slots and places.
function addSlot(draft: mut<Draft>, role: SlotRole, type: uint32, mode: uint32): Id<Slot> {
    return draft.code.slots.add(new Slot(role, typeAt(type), passing(mode), null, new Id<ScopeMark>(0)));
}

export function input(draft: mut<Draft>, type: uint32, mode: uint32): uint32 {
    const role = new InputSlot(draft.inputSlots.count());
    const slot = addSlot(draft, role, type, mode);
    draft.inputSlots.append(slot);
    return slot.position;
}

export function captureSlot(draft: mut<Draft>, type: uint32, mode: uint32): uint32 {
    const role = new CaptureSlot(draft.captureSlots.count());
    const slot = addSlot(draft, role, type, mode);
    draft.captureSlots.append(slot);
    return slot.position;
}

export function local(draft: mut<Draft>, type: uint32, mode: uint32): uint32 { return addSlot(draft, localSlot, type, mode).position; }
export function temporary(draft: mut<Draft>, type: uint32, mode: uint32): uint32 {
    return addSlot(draft, temporarySlot, type, mode).position;
}
export function output(draft: mut<Draft>, type: uint32, mode: uint32): uint32 { return addSlot(draft, resultSlot, type, mode).position; }

export function fieldStep(draft: mut<Draft>, position: uint32, type: uint32): void {
    draft.steps.append(draft.code.steps.add(new FieldStep(position, typeAt(type))));
}
export function elementStep(draft: mut<Draft>, index: uint32, type: uint32): void {
    draft.steps.append(draft.code.steps.add(new ElementStep(slotAt(index), typeAt(type))));
}
export function armStep(draft: mut<Draft>, type: uint32): void { draft.steps.append(draft.code.steps.add(new ArmStep(typeAt(type)))); }
export function targetStep(draft: mut<Draft>, type: uint32): void {
    draft.steps.append(draft.code.steps.add(new TargetStep(typeAt(type))));
}

export function place(draft: mut<Draft>, root: uint32, type: uint32): uint32 {
    const steps = draft.code.pool.run(draft.steps);
    draft.steps.clear();
    return draft.code.places.add(new Place(slotAt(root), steps, typeAt(type))).position;
}

// Operations. Each is added to the block that is written now.
function add(draft: mut<Draft>, operation: Operation): void {
    draft.operations.append(draft.code.operations.add(new OperationRow(origin(), operation)));
}

export function moves(draft: mut<Draft>, result: uint32, source: uint32): void { add(draft, new Move(slotAt(result), placeAt(source))); }
export function copies(draft: mut<Draft>, result: uint32, source: uint32): void {
    add(draft, new Copy(slotAt(result), placeAt(source), false));
}
export function lends(draft: mut<Draft>, result: uint32, source: uint32, mode: uint32): void {
    add(draft, new Borrow(slotAt(result), placeAt(source), passing(mode)));
}
export function writes(draft: mut<Draft>, destination: uint32, value: uint32): void {
    add(draft, new Write(placeAt(destination), slotAt(value)));
}
export function begins(draft: mut<Draft>, result: uint32, type: uint32): void { add(draft, new Begin(slotAt(result), typeAt(type))); }
export function completes(draft: mut<Draft>, object: uint32): void { add(draft, new Complete(slotAt(object))); }
export function identity(draft: mut<Draft>, result: uint32, left: uint32, right: uint32): void {
    add(draft, new Compare(slotAt(result), relationEqual, compareIdentity, placeAt(left), placeAt(right)));
}

// Blocks inside an operation, in the order in which it names them.
export function opens(draft: mut<Draft>): void { draft.starts.append(draft.operations.count()); }
export function ends(draft: mut<Draft>): void {
    const start = draft.starts.pop();
    let inside = new IdList<OperationRow>();
    for (let position = start; position < draft.operations.count(); position += 1) inside.append(draft.operations.at(position));
    draft.operations.truncate(start);
    const block = draft.code.block(inside);
    draft.firsts.append(block.first);
    draft.counts.append(block.count);
}
function lastBlock(draft: mut<Draft>): Block {
    const first = draft.firsts.pop();
    return new Block(first, draft.counts.pop());
}

export function readsPlace(draft: mut<Draft>, position: uint32): void { appendRow<Operand>(draft.operands, placeAt(position)); }
export function readsConstant(draft: mut<Draft>, position: uint32): void { appendRow<Operand>(draft.operands, new Id<Constant>(position)); }

export function chooses(draft: mut<Draft>): void {
    const no = lastBlock(draft);
    const yes = lastBlock(draft);
    const test = popRow(draft.operands);
    add(draft, new Choose(test, yes, no));
}
export function loop(draft: mut<Draft>): uint32 { return draft.code.loops.add(new LoopMark()).position; }
export function repeats(draft: mut<Draft>, mark: uint32): void {
    const step = lastBlock(draft);
    const body = lastBlock(draft);
    add(draft, new Loop(new Id<LoopMark>(mark), body, step));
}
export function returns(draft: mut<Draft>): void { add(draft, new Leave(returnExit)); }
export function breaks(draft: mut<Draft>, mark: uint32): void { add(draft, new Leave(new BreakExit(new Id<LoopMark>(mark)))); }
export function continues(draft: mut<Draft>, mark: uint32): void { add(draft, new Leave(new ContinueExit(new Id<LoopMark>(mark)))); }

function operator(name: string): NumericOperator {
    if (name === "Add") return opAdd;
    return name === "Subtract" ? opSubtract : opMultiply;
}
export function computes(draft: mut<Draft>, result: uint32, name: string): void {
    const right = popRow(draft.operands);
    const left = popRow(draft.operands);
    add(draft, new Arithmetic(slotAt(result), new NumericOperation(operator(name), domainInt32, modeChecked), left, right));
}
export function compares(draft: mut<Draft>, result: uint32, name: string): void {
    const right = popRow(draft.operands);
    const left = popRow(draft.operands);
    add(draft, new Compare(slotAt(result), name === "less" ? relationLess : relationEqual, domainInt32, left, right));
}
export function negates(draft: mut<Draft>, result: uint32): void {
    const operand = popRow(draft.operands);
    add(draft, new Not(slotAt(result), operand));
}
export function testsArm(draft: mut<Draft>, result: uint32, source: uint32, arm: uint32): void {
    let arms = new IdList<TypeRow>();
    arms.append(typeAt(arm));
    const run = draft.code.pool.run(arms);
    add(draft, new Test(slotAt(result), placeAt(source), run));
}

export function take(draft: mut<Draft>, value: uint32): void { draft.taken.append(draft.code.taken.add(slotAt(value))); }

function calls(draft: mut<Draft>, result: uint32, target: Target): void {
    const inputs = draft.code.pool.run(draft.taken);
    draft.taken.clear();
    add(draft, new Call(result === 0 ? null : slotAt(result - 1), target, inputs));
}

// `result` is one more than the position of a slot, or zero.
export function callsInstance(draft: mut<Draft>, result: uint32, target: uint32): void { calls(draft, result, new Id<InstanceKey>(target)); }
export function callsValue(draft: mut<Draft>, result: uint32, callee: uint32): void { calls(draft, result, new ValueTarget(slotAt(callee))); }
export function callsMember(draft: mut<Draft>, result: uint32, member: uint32): void { calls(draft, result, new SlotTarget(member)); }

export function capture(draft: mut<Draft>, value: uint32, source: uint32): void {
    draft.captured.append(draft.code.captures.add(new Capture(slotAt(value), placeAt(source))));
}

export function closes(draft: mut<Draft>, result: uint32, body: uint32): void {
    const captures = draft.code.pool.run(draft.captured);
    draft.captured.clear();
    add(draft, new ClosureBuild(slotAt(result), new Id<ClosureKey>(body), captures));
}

export function shows(draft: mut<Draft>, result: uint32, delivery: uint32, value: uint32, mode: uint32): void {
    add(draft, new InterfaceBuild(slotAt(result), new Id<DeliveryKey>(delivery), slotAt(value), passing(mode)));
}

// Scopes, and what they release.
export function scope(draft: mut<Draft>): uint32 { return draft.code.scopes.add(new ScopeMark()).position; }
export function scoped(draft: mut<Draft>, mark: uint32): void {
    const body = lastBlock(draft);
    add(draft, new Scope(new Id<ScopeMark>(mark), body));
}
export function protects(draft: mut<Draft>, error: uint32, pending: uint32): void {
    let finalizer: Finalizer | null = null;
    if (pending !== 0) finalizer = new Finalizer(slotAt(pending - 1), lastBlock(draft));
    let handler: Handler | null = null;
    if (error !== 0) handler = new Handler(slotAt(error - 1), lastBlock(draft));
    const body = lastBlock(draft);
    add(draft, new Protect(body, handler, finalizer));
}
export function raises(draft: mut<Draft>, error: uint32): void { add(draft, new Leave(new ThrowExit(slotAt(error)))); }
export function errorSlot(draft: mut<Draft>, type: uint32): uint32 { return addSlot(draft, new SlotUse("error"), type, 2).position; }
export function lastOperation(draft: Draft): uint32 { return draft.code.operations.count() - 1; }

// `flag` is one more than a flag, or zero. An arm is one more than a type.
export function release(draft: mut<Draft>, source: uint32, type: uint32, flag: uint32, arm: uint32): uint32 {
    if (arm !== 0) {
        let arms = new IdList<TypeRow>();
        arms.append(typeAt(arm - 1));
        const run = draft.facts.pool.run(arms);
        return draft.facts.releases.add(new Release(placeAt(source), typeAt(type), new ByArm(placeAt(source), run), false)).position;
    }
    if (flag !== 0) return draft.facts.releases.add(new Release(placeAt(source), typeAt(type), new ByFlag(new Id<Flag>(flag - 1)), false)).position;
    return draft.facts.releases.add(new Release(placeAt(source), typeAt(type), always, false)).position;
}
export function either(draft: mut<Draft>, flag: uint32, first: uint32, second: uint32): uint32 {
    const yes = rowAt(draft.runs, first);
    const no = rowAt(draft.runs, second);
    return draft.facts.releases.add(new Either(new Id<Flag>(flag), yes, no)).position;
}
export function step(draft: mut<Draft>, release: uint32): void { draft.released.append(new Id<ReleaseStep>(release)); }
export function steps(draft: mut<Draft>): uint32 {
    const run = draft.facts.pool.run(draft.released);
    draft.released.clear();
    appendRow(draft.runs, run);
    return rowCount(draft.runs) - 1;
}
function way(name: string): EdgeWay {
    if (name === "completed") return wayCompleted;
    if (name === "failed") return wayFailed;
    if (name === "closed") return wayClosed;
    if (name === "left") return wayLeft;
    if (name === "yes") return wayYes;
    return name === "no" ? wayNo : wayReleased;
}
export function exit(draft: mut<Draft>, mark: uint32, operation: uint32, name: string, run: uint32): void {
    const edge = new Edge(new Id<OperationRow>(operation), way(name));
    const list = rowAt(draft.runs, run);
    draft.exits.append(draft.facts.exits.add(new ScopeExit(new Id<ScopeMark>(mark), edge, list)));
}
// All exits of the next scope are there.
export function exits(draft: mut<Draft>): void {
    const run = draft.facts.pool.run(draft.exits);
    draft.exits.clear();
    draft.facts.scopes.append(run);
}
export function edge(draft: mut<Draft>, operation: uint32, name: string): void {
    draft.edges.append(draft.facts.edges.add(new Edge(new Id<OperationRow>(operation), way(name))));
}
export function flagSet(draft: mut<Draft>): void {
    draft.set = draft.facts.pool.run(draft.edges);
    draft.edges.clear();
}
export function flagClear(draft: mut<Draft>): void {
    const clear = draft.facts.pool.run(draft.edges);
    draft.edges.clear();
    const set = draft.set;
    if (set === null) return;
    draft.facts.flags.add(new Flag(set, clear));
}
export function operationFacts(draft: mut<Draft>, previous: uint32, completes: boolean): void {
    draft.previous.append(previous);
    draft.completes.append(completes ? 1 : 0);
}

// Functions. `result` is one more than the position of a slot, or zero.
function signature(builder: mut<Builder>, draft: Draft, type: uint32, mode: uint32): CallSignature {
    let inputs = new IdList<Input>();
    for (let position: uint32 = 0; position < draft.inputSlots.count(); position += 1) {
        const slot = draft.code.slots.at(draft.inputSlots.at(position));
        inputs.append(builder.rows.inputs.add(new Input(slot.type, slot.content)));
    }
    const run = builder.rows.pool.run(inputs);
    return new CallSignature(run, typeAt(type), passing(mode), builder.types.ownedBinding());
}

function finish(draft: owned<Draft>, result: uint32): Verified {
    const root = draft.code.block(draft.operations);
    const inputs = draft.code.pool.run(draft.inputSlots);
    const captures = draft.code.pool.run(draft.captureSlots);
    const empty = new BodyRows();
    const code = move(draft.code);
    draft.code = move(empty);
    const body = new Body(move(code), inputs, captures, result === 0 ? null : slotAt(result - 1), root);
    // Nothing waits, and nothing is released if the test does not say it.
    const none = new Facts();
    let facts = move(draft.facts);
    draft.facts = move(none);
    const releases = facts.pool.run(new IdList<ReleaseStep>());
    const live = facts.pool.run(new IdList<LivePlace>());
    const continuations = facts.pool.run(new IdList<Continuation>());
    for (let position: uint32 = 0; position < body.rows.operations.count(); position += 1) {
        let known: uint32 = 0;
        if (position < draft.previous.count()) known = draft.previous.at(position);
        const completes = position >= draft.completes.count() || draft.completes.at(position) !== 0;
        let previous = releases;
        if (known !== 0) previous = rowAt(draft.runs, known - 1);
        facts.operations.append(new OperationFacts(true, completes, previous, live, continuations));
    }
    return new Verified(move(body), move(facts));
}

export function instance(builder: mut<Builder>, draft: owned<Draft>, name: string, result: uint32, type: uint32, mode: uint32): uint32 {
    const header = signature(builder, draft, type, mode);
    const position = builder.rows.instances.count();
    builder.rows.instances.append(new Instance(definition(name), ordinaryForm, header, finish(move(draft), result)));
    return position;
}

export function closure(builder: mut<Builder>, draft: owned<Draft>, result: uint32, type: uint32, mode: uint32): uint32 {
    const header = signature(builder, draft, type, mode);
    const position = builder.rows.closures.count();
    builder.rows.closures.append(new Closure(origin(), ordinaryForm, header, finish(move(draft), result)));
    return position;
}

export function member(builder: mut<Builder>, instance: uint32): void { builder.functions.append(new Id<InstanceKey>(instance)); }

export function delivery(builder: mut<Builder>, concrete: uint32, seen: uint32): uint32 {
    const functions = builder.rows.pool.run(builder.functions);
    builder.functions.clear();
    const position = builder.rows.deliveries.count();
    builder.rows.deliveries.append(new Delivery(typeAt(concrete), typeAt(seen), functions));
    return position;
}

export function entry(builder: mut<Builder>, name: string, instance: uint32): void {
    builder.rows.entries.add(new Entry(new Id<ModuleKey>(0), name, new Id<InstanceKey>(instance)));
}

export function program(builder: owned<Builder>): Program {
    const noTypes = new Types();
    const noRows = new ProgramRows();
    const types = move(builder.types);
    builder.types = move(noTypes);
    const rows = move(builder.rows);
    builder.rows = move(noRows);
    let sites = new Table<Node, Site>();
    sites.append(new Site(new Id<ModuleKey>(0), 3, 7));
    return new Program(move(types), move(rows), move(sites), null);
}

export function wholeNumber(builder: mut<Builder>, value: uint32): uint32 {
    return builder.rows.constants.add(new ScalarConstant(builder.types.primitive(kindInt32), Scalar.number(domainInt32, new NumericBits(0, value)))).position;
}

// The text of a module with all functions of the program, each exported under its name.
export function print(program: Program): string {
    const layout = new Layout(program);
    let link = new Link(new Module("app", "main", "src/main.ts"), "./runtime/");
    for (let position: uint32 = 0; position < program.rows.instances.count(); position += 1) {
        const id = new Id<InstanceKey>(position);
        const code: borrow<Verified> = program.rows.instances.at(id).code;
        const source = new Source(program, layout, code, position);
        let frame = new Frame(link, code.body.rows.slots.count());
        const routine = writeBody(frame, source);
        const binding = link.instance(program, id);
        link.item(new FunctionItem(binding, plainRoutine, routine));
        link.item(new Export(binding, program.rows.instances.at(id).name));
    }
    writeHelpers(link, program, layout);
    link.finish();
    return printModule(link.tree);
}

// Answers of layout.
export function layout(program: Program): Layout { return new Layout(program); }
export function tagged(layout: Layout, type: uint32): boolean { return layout.shapes.tagged(typeAt(type)); }
export function tag(layout: Layout, type: uint32): uint32 { return layout.tags.at(typeAt(type)); }
export function fixed(layout: Layout, type: uint32): boolean { return layout.fixed.fixed(typeAt(type)); }
export function releases(layout: Layout, type: uint32): boolean { return layout.releasing.has(typeAt(type)); }
export function throws(layout: Layout, type: uint32): boolean { return layout.releasing.throws(typeAt(type)); }
export function addressed(layout: Layout, body: uint32, slot: uint32): boolean {
    return layout.loans.addressed(layout.loans.slot(body, slotAt(slot)));
}
export function key(layout: Layout, body: uint32, slot: uint32): string | null { return layout.loans.key(layout.loans.slot(body, slotAt(slot))); }
export function boxed(layout: Layout, body: uint32, slot: uint32): boolean { return layout.loans.boxed(body, slotAt(slot)); }
