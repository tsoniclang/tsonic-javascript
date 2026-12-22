import { Arena } from "@base/arena";
import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Table } from "@base/table";
import { Body, BodyRows } from "@core/body";
import { ArrayBuild, ArrayFill, Begin, Capture, ClosureBuild, Complete, InterfaceBuild, Widen } from "@core/build";
import { type BuiltIn, builtAtomic, builtError, builtLoad, builtLock, builtMutex, builtShared, builtStore, BuiltInTarget, builtUpgrade, builtWeaken,
    Call, SlotTarget, type Target, ValueTarget } from "@core/call";
import { Arithmetic, Compare, compareIdentity, Not, NumericOperation, relationEqual, relationLess, Test } from "@core/compute";
import { AbsentConstant, AggregateConstant, CallableConstant, type Constant, ScalarConstant, TextConstant } from "@core/constant";
import { BreakExit, Choose, ContinueExit, Leave, Loop, returnExit } from "@core/control";
import { Block } from "@core/block";
import type { ClosureKey, DeliveryKey, ExternalKey, InstanceKey, ModuleConstantKey } from "@core/key";
import { LoopMark, ScopeMark } from "@core/marks";
import { type Operation, OperationRow } from "@core/operation";
import { Origin, roleWritten } from "@core/origin";
import { ArmStep, ElementStep, FieldStep, type Operand, Place, type Step, type Taken, TargetStep } from "@core/place";
import { CaptureSlot, InputSlot, localSlot, resultSlot, Slot, type SlotRole, temporarySlot } from "@core/slot";
import { Borrow, Copy, Move, Write } from "@core/transfer";
import type { Continuation, LivePlace, ReleaseStep } from "@core/release";
import { Facts, OperationFacts, Verified } from "@core/verified";
import type { Declaration } from "@names/declaration";
import { domainInt32, domainUInt32 } from "@names/standard";
import { Uint32Vector } from "@base/uint32-vector";
import { appendRow, createList, type List, popRow, rowAt, rowCount } from "@platform/list";
import { type NumericOperator, opAdd, opMultiply, opSubtract } from "@syntax/operators";
import { modeChecked } from "@types/operators";
import { Delivery, Entry, External, Module, ModuleConstant, Site } from "@program/boundary";
import { Closure, Instance, ordinaryForm } from "@program/function";
import { ClassLayout, Cleanup, type CleanupPart, Field, FieldPart } from "@program/layout";
import { Program, ProgramRows } from "@program/program";
import { CallSignature, Definition, Input } from "@program/signature";
import { ExternalRules } from "@source/external";
import type { ParameterRule } from "@source/parameter";
import type { ModuleKey } from "@source/project";
import { OperationEffects } from "@source/provider-effects";
import type { Node } from "@syntax/node";
import { kindAbsence, kindAtomic, kindBoolean, kindError, kindFixedArray, kindFloat64, kindGuard, kindInt32, kindInt64, kindInterface,
    kindMutex, kindNominal, kindShared, kindString, kindTask, kindUInt8, kindVoid, kindWeak, type Kind } from "@types/domains";
import { Types } from "@types/formation";
import { leafOrigin, mutableMode, Provider, readMode, ResultBinding, type ResultBindingId } from "@types/origins";
import { mutablePassing, ownedPassing, ParameterList, type PassingMode, readPassing, type TypeId, type TypeRow } from "@types/type-rows";
import { NumericBits } from "@platform/bits";
import { Scalar } from "@types/value";
import { type borrow, is, move, type mut, type owned, type uint32 } from "tsonic/core";
import { writeBody } from "../../src/emit/body.js";
import { newConstant } from "../../src/emit/constant.js";
import { Frame } from "../../src/emit/frame.js";
import { writeHelpers } from "../../src/emit/helper.js";
import { Link } from "../../src/emit/link.js";
import { Source } from "../../src/emit/source.js";
import { Layout } from "../../src/layout/layout.js";
import { printModule } from "../../src/printer/module.js";
import { conventionLocations, ExternalBinding, LoadingEvidence, profileWorker, ProviderFunction } from "../../src/project/bindings.js";
import { JavaScriptFile } from "../../src/project/files.js";
import type { Links } from "../../src/project/links.js";
import { ConstantItem, Export, FunctionItem } from "../../src/tree/module.js";
import { plainRoutine } from "../../src/tree/routine.js";
import { connect } from "./links.js";

// Writes a program from plain numbers. A list is gathered first and taken by the next row that needs it.
// A mode is 0 for a loan to read, 1 for a loan to change and 2 for a value.
export class Builder {
    types: Types;
    rows: ProgramRows;
    typeList: IdList<TypeRow>;
    parameters: ParameterList;
    fields: IdList<Field>;
    parts: IdList<CleanupPart>;
    components: IdList<Constant>;
    functions: IdList<InstanceKey>;
    declarations: uint32;
    // The module of what is added now.
    module: uint32;
    bindings: List<ExternalBinding>;

    constructor() {
        this.types = new Types();
        this.rows = new ProgramRows();
        this.typeList = new IdList<TypeRow>();
        this.parameters = new ParameterList();
        this.fields = new IdList<Field>();
        this.parts = new IdList<CleanupPart>();
        this.components = new IdList<Constant>();
        this.functions = new IdList<InstanceKey>();
        this.declarations = 0;
        this.module = 0;
        this.bindings = createList<ExternalBinding>();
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
function definition(builder: Builder, name: string): Definition { return new Definition(origin(), new Id<ModuleKey>(builder.module), name); }

// A program with one module.
export function createBuilder(): Builder {
    let builder = new Builder();
    builder.rows.modules.append(new Module("app", "main", "src/main.ts"));
    return move(builder);
}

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
export function weak(builder: mut<Builder>, payload: uint32): uint32 { return resource(builder, kindWeak, payload); }
export function atomic(builder: mut<Builder>, payload: uint32): uint32 { return resource(builder, kindAtomic, payload); }
export function mutex(builder: mut<Builder>, payload: uint32): uint32 { return resource(builder, kindMutex, payload); }
export function guard(builder: mut<Builder>, payload: uint32): uint32 { return resource(builder, kindGuard, payload); }
export function task(builder: mut<Builder>, payload: uint32): uint32 { return resource(builder, kindTask, payload); }
export function failure(builder: mut<Builder>): uint32 { return builder.types.library(kindError, new IdList<TypeRow>()).position; }

// A loan as the result comes from the first input.
function resultBinding(builder: mut<Builder>, mode: uint32): ResultBindingId {
    if (mode === 2) return builder.types.ownedBinding();
    const access = mode === 1 ? mutableMode : readMode;
    let binding = new ResultBinding(access);
    binding.append(0, new IdList<Declaration>(), new Provider(0, false, null), access, leafOrigin);
    return builder.types.internBinding(move(binding));
}

export function callable(builder: mut<Builder>, result: uint32, mode: uint32): uint32 {
    const binding = resultBinding(builder, mode);
    const type = builder.types.callable(builder.parameters, typeAt(result), binding);
    builder.parameters.clear();
    return type.position;
}

export function declared(builder: mut<Builder>, kind: Kind): TypeId {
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
    layoutOf(builder, type, name);
    return type.position;
}

// Gives the fields to a class that is declared.
export function layoutOf(builder: mut<Builder>, type: TypeId, name: string): void {
    const fields = builder.rows.pool.run(builder.fields);
    builder.fields.clear();
    builder.rows.addClass(new ClassLayout(origin(), type, name, false, fields));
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

    constructor() {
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

// A constant of a module, as a place without steps.
export function constantPlace(draft: mut<Draft>, constant: uint32, type: uint32): uint32 {
    const steps = draft.code.pool.run(new IdList<Step>());
    return draft.code.places.add(new Place(new Id<ModuleConstantKey>(constant), steps, typeAt(type))).position;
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
export function takeConstant(draft: mut<Draft>, value: uint32): void { draft.taken.append(draft.code.taken.add(new Id<Constant>(value))); }

function calls(draft: mut<Draft>, result: uint32, target: Target): void {
    const inputs = draft.code.pool.run(draft.taken);
    draft.taken.clear();
    add(draft, new Call(result === 0 ? null : slotAt(result - 1), target, inputs));
}

// `result` is one more than the position of a slot, or zero.
export function callsInstance(draft: mut<Draft>, result: uint32, target: uint32): void { calls(draft, result, new Id<InstanceKey>(target)); }
export function callsValue(draft: mut<Draft>, result: uint32, callee: uint32): void { calls(draft, result, new ValueTarget(slotAt(callee))); }
export function callsExternal(draft: mut<Draft>, result: uint32, target: uint32): void { calls(draft, result, new Id<ExternalKey>(target)); }
export function callsConstant(draft: mut<Draft>, result: uint32, callee: uint32): void {
    calls(draft, result, new ValueTarget(new Id<Constant>(callee)));
}
function builtIn(name: string): BuiltIn {
    if (name === "shared") return builtShared;
    if (name === "atomic") return builtAtomic;
    if (name === "mutex") return builtMutex;
    if (name === "error") return builtError;
    if (name === "weaken") return builtWeaken;
    if (name === "upgrade") return builtUpgrade;
    if (name === "load") return builtLoad;
    return name === "store" ? builtStore : builtLock;
}
export function callsBuiltIn(draft: mut<Draft>, result: uint32, name: string, type: uint32): void {
    calls(draft, result, new BuiltInTarget(builtIn(name), typeAt(type)));
}
export function buildsArray(draft: mut<Draft>, result: uint32, type: uint32): void {
    const elements = draft.code.pool.run(draft.taken);
    draft.taken.clear();
    add(draft, new ArrayBuild(slotAt(result), typeAt(type), elements));
}
export function fillsArray(draft: mut<Draft>, result: uint32, type: uint32): void { add(draft, new ArrayFill(slotAt(result), typeAt(type))); }
export function widens(draft: mut<Draft>, result: uint32, from: uint32, to: uint32): void {
    const last = draft.taken.pop();
    const value: Taken = draft.code.taken.at(last);
    add(draft, new Widen(slotAt(result), typeAt(from), typeAt(to), value));
}
export function writesConstant(draft: mut<Draft>, destination: uint32, value: uint32): void {
    add(draft, new Write(placeAt(destination), new Id<Constant>(value)));
}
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
    // Nothing is released, and nothing waits.
    let facts = new Facts();
    const releases = facts.pool.run(new IdList<ReleaseStep>());
    const live = facts.pool.run(new IdList<LivePlace>());
    const continuations = facts.pool.run(new IdList<Continuation>());
    for (let position: uint32 = 0; position < body.rows.operations.count(); position += 1) {
        facts.operations.append(new OperationFacts(true, true, releases, live, continuations));
    }
    return new Verified(move(body), move(facts));
}

export function instance(builder: mut<Builder>, draft: owned<Draft>, name: string, result: uint32, type: uint32, mode: uint32): uint32 {
    const header = signature(builder, draft, type, mode);
    const position = builder.rows.instances.count();
    const named = definition(builder, name);
    builder.rows.instances.append(new Instance(named, ordinaryForm, header, finish(move(draft), result)));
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

// Constants. An aggregate takes the parts that were added before it.
export function wholeNumber(builder: mut<Builder>, value: uint32): uint32 {
    const type = builder.types.primitive(kindInt32);
    return builder.rows.constants.add(new ScalarConstant(type, Scalar.number(domainInt32, new NumericBits(0, value)))).position;
}
export function truthValue(builder: mut<Builder>, value: boolean): uint32 {
    const type = builder.types.primitive(kindBoolean);
    return builder.rows.constants.add(new ScalarConstant(type, Scalar.logical(value))).position;
}
export function textValue(builder: mut<Builder>, value: string): uint32 { return builder.rows.constants.add(new TextConstant(value)).position; }
export function absentValue(builder: mut<Builder>): uint32 {
    const type = builder.types.primitive(kindAbsence);
    return builder.rows.constants.add(new AbsentConstant(type)).position;
}
export function functionValue(builder: mut<Builder>, type: uint32, instance: uint32): uint32 {
    return builder.rows.constants.add(new CallableConstant(typeAt(type), new Id<InstanceKey>(instance))).position;
}
export function externalValue(builder: mut<Builder>, type: uint32, external: uint32): uint32 {
    return builder.rows.constants.add(new CallableConstant(typeAt(type), new Id<ExternalKey>(external))).position;
}
export function component(builder: mut<Builder>, constant: uint32): void { builder.components.append(new Id<Constant>(constant)); }
export function aggregate(builder: mut<Builder>, type: uint32): uint32 {
    const parts = builder.rows.pool.run(builder.components);
    builder.components.clear();
    return builder.rows.constants.add(new AggregateConstant(typeAt(type), parts)).position;
}
export function moduleConstant(builder: mut<Builder>, name: string, type: uint32, value: uint32): uint32 {
    const position = builder.rows.moduleConstants.count();
    const named = definition(builder, name);
    builder.rows.moduleConstants.append(new ModuleConstant(named, typeAt(type), new Id<Constant>(value)));
    return position;
}

// A second module. What follows is defined in it.
export function module(builder: mut<Builder>, name: string): void {
    builder.module = builder.rows.modules.count();
    builder.rows.modules.append(new Module("app", name, name));
}

// A function that a module of the platform supplies. The inputs of the draft are its inputs.
export function external(builder: mut<Builder>, draft: Draft, name: string, specifier: string, type: uint32, mode: uint32): uint32 {
    const header = signature(builder, draft, type, mode);
    const rules = new ExternalRules("1", 0, createList<ParameterRule>(), new OperationEffects(false, true, false, null, false));
    const position = builder.rows.externals.count();
    const named = definition(builder, name);
    builder.rows.externals.append(new External(named, header, move(rules)));
    const target = new ProviderFunction(specifier, name, conventionLocations);
    const proof = new LoadingEvidence("a", "b", "c", true, profileWorker);
    appendRow(builder.bindings, new ExternalBinding(new Id<ExternalKey>(position), "1", target, proof));
    return position;
}

// The text of each output module. All functions of the program are exported under their names.
export function print(builder: owned<Builder>): List<JavaScriptFile> {
    const none = createList<ExternalBinding>();
    const bindings = move(builder.bindings);
    builder.bindings = move(none);
    const whole = program(move(builder));
    const links = connect(whole, bindings);
    const layout = new Layout(whole);
    let files = createList<JavaScriptFile>();
    for (let file: uint32 = 0; file < links.modules.count(); file += 1) appendRow(files, printed(whole, layout, links, file));
    return move(files);
}

function printed(program: Program, layout: Layout, links: Links, file: uint32): JavaScriptFile {
    let link = new Link(program, links, file);
    const module = links.modules.at(file);
    for (let position: uint32 = 0; position < module.functions.count(); position += 1) {
        const id = module.functions.at(position);
        const code: borrow<Verified> = program.rows.instances.at(id).code;
        const source = new Source(program, layout, code, id.position);
        let frame = new Frame(link, code.body.rows.slots.count());
        const routine = writeBody(frame, source);
        const binding = link.instance(program, id);
        link.item(new FunctionItem(binding, plainRoutine, routine));
    }
    for (let position: uint32 = 0; position < module.constants.count(); position += 1) {
        const id = module.constants.at(position);
        const value = newConstant(link, program, layout, program.rows.moduleConstants.at(id).value);
        const binding = link.constantBinding(program, id);
        link.item(new ConstantItem(binding, value));
    }
    const exports = links.exports(file);
    for (let position: uint32 = 0; position < rowCount(exports); position += 1) {
        const row = rowAt(exports, position);
        const target = row.target;
        const binding = is<Id<InstanceKey>>(target) ? link.instance(program, target) : link.constantBinding(program, target);
        link.item(new Export(binding, row.name));
    }
    writeHelpers(link, program, layout);
    link.finish();
    return new JavaScriptFile(module.path, printModule(link.tree));
}
export function fileCount(files: List<JavaScriptFile>): uint32 { return rowCount(files); }
export function filePath(files: List<JavaScriptFile>, position: uint32): string { return rowAt(files, position).path; }
export function fileText(files: List<JavaScriptFile>, position: uint32): string { return rowAt(files, position).text; }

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
