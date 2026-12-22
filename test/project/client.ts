import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Table } from "@base/table";
import { Body, BodyRows } from "@core/body";
import { Capture, ClosureBuild, InterfaceBuild } from "@core/build";
import { builtLock, builtMutex, BuiltInTarget, Call, type Target } from "@core/call";
import { Arithmetic, NumericOperation } from "@core/compute";
import { domainInt32 } from "@names/standard";
import { AggregateConstant, CallableConstant, type Constant, TextConstant } from "@core/constant";
import type { ClosureKey, DeliveryKey, ExternalKey, InstanceId, InstanceKey, ModuleConstantKey } from "@core/key";
import { ScopeMark } from "@core/marks";
import { type Operation, OperationRow } from "@core/operation";
import { Origin, roleWritten } from "@core/origin";
import { type Place, Place as PlaceRow, type Step, type Taken, TargetStep } from "@core/place";
import { always, Release } from "@core/release";
import { CaptureSlot, InputSlot, localSlot, resultSlot, Slot, type SlotRole, temporarySlot } from "@core/slot";
import { Copy, Write } from "@core/transfer";
import { Facts, Verified } from "@core/verified";
import { appendRow, createList, type List } from "@platform/list";
import { type Entry, Entry as EntryRow, External, Module, ModuleConstant, Site } from "@program/boundary";
import { Closure, Instance, ordinaryForm, taskForm } from "@program/function";
import { Program, ProgramRows } from "@program/program";
import { CallSignature, Definition, Input } from "@program/signature";
import { ExternalRules } from "@source/external";
import type { ParameterRule } from "@source/parameter";
import type { ModuleKey } from "@source/project";
import { OperationEffects } from "@source/provider-effects";
import type { Node } from "@syntax/node";
import { opAdd } from "@syntax/operators";
import { kindNominal } from "@types/domains";
import { modeChecked } from "@types/operators";
import { Types } from "@types/formation";
import { mutablePassing, ownedPassing, type TypeId, type TypeRow } from "@types/type-rows";
import { move, type mut, type owned, type uint32 } from "tsonic/core";
import { conventionLocations, conventionValues, ExternalBinding, LoadingEvidence, profileMain, profileWorker,
    ProviderFunction } from "../../src/project/bindings.js";
import { emitProject, type JavaScriptEmission } from "../../src/project/emission.js";
import { type ExportChoice, ExportName, JavaScriptOptions } from "../../src/project/options.js";
import { absence, array, Builder, callable, cleanup, declared, delivery, field, fieldPart, float64, int32, layoutOf, member, mutex, nothing,
    plainFacts, record, shared, text, typeItem, union, view, wholeNumber } from "../program/client.js";
import { emitModule } from "../../src/emit/module.js";

// A program with several modules, written from plain numbers. Every operation and declaration has a node of its own.
class Project {
    builder: Builder;
    sites: Table<Node, Site>;
    constants: IdList<Constant>;
    main: InstanceId | null;

    constructor() {
        this.builder = new Builder();
        this.sites = new Table<Node, Site>();
        this.constants = new IdList<Constant>();
        this.main = null;
    }
}

function typeAt(position: uint32): TypeId { return new Id<TypeRow>(position); }
function slotAt(position: uint32): Id<Slot> { return new Id<Slot>(position); }
function moduleAt(position: uint32): Id<ModuleKey> { return new Id<ModuleKey>(position); }
function instanceAt(position: uint32): InstanceId { return new Id<InstanceKey>(position); }
function origin(node: uint32): Origin { return new Origin(new Id<Node>(node), roleWritten); }

export function createProject(): Project { return new Project(); }

export function module(project: mut<Project>, name: string): uint32 {
    const position = project.builder.rows.modules.count();
    project.builder.rows.modules.append(new Module("project", name, name));
    return position;
}

export function site(project: mut<Project>, module: uint32, start: uint32): uint32 {
    const position = project.sites.count();
    project.sites.append(new Site(moduleAt(module), start, start + 1));
    return position;
}

export function number(project: mut<Project>): uint32 { return int32(project.builder); }
export function none(project: mut<Project>): uint32 { return nothing(project.builder); }
export function arrow(project: mut<Project>): uint32 {
    const result = nothing(project.builder);
    return callable(project.builder, result, 2);
}
// Contents of a `Mutex`.
export function words(project: mut<Project>): uint32 { return text(project.builder); }
export function large(project: mut<Project>): uint32 { return float64(project.builder); }
export function mutexOf(project: mut<Project>, type: uint32): uint32 { return mutex(project.builder, type); }
export function counted(project: mut<Project>, type: uint32): uint32 { return shared(project.builder, type); }
export function row(project: mut<Project>, element: uint32, length: uint32): uint32 { return array(project.builder, element, length); }
export function holder(project: mut<Project>, type: uint32, change: boolean): uint32 {
    field(project.builder, "value", type, change ? 1 : 2);
    return record(project.builder, "Holder");
}
// A class that contains itself, or nothing.
export function endless(project: mut<Project>): uint32 {
    const type = declared(project.builder, kindNominal);
    const nothing = absence(project.builder);
    typeItem(project.builder, nothing);
    typeItem(project.builder, type.position);
    const inside = union(project.builder);
    field(project.builder, "next", inside, 2);
    layoutOf(project.builder, type, "Endless");
    return type.position;
}
export function owner(project: mut<Project>, name: string): uint32 { return record(project.builder, name); }
export function hook(project: mut<Project>, type: uint32, instance: uint32): void { cleanup(project.builder, type, instance + 1); }
// A class that releases its only field.
export function owns(project: mut<Project>, type: uint32): uint32 {
    const outer = holder(project, type, false);
    fieldPart(project.builder, 0, type);
    cleanup(project.builder, outer, 0);
    return outer;
}
export function face(project: mut<Project>): uint32 { return view(project.builder); }
export function shown(project: mut<Project>, concrete: uint32, seen: uint32, instance: uint32): uint32 {
    member(project.builder, instance);
    return delivery(project.builder, concrete, seen);
}

// Constants. An aggregate takes the parts that were added before it.
export function functionValue(project: mut<Project>, type: uint32, instance: uint32): uint32 {
    return project.builder.rows.constants.add(new CallableConstant(typeAt(type), instanceAt(instance))).position;
}
export function externalValue(project: mut<Project>, type: uint32, external: uint32): uint32 {
    return project.builder.rows.constants.add(new CallableConstant(typeAt(type), new Id<ExternalKey>(external))).position;
}
export function textValue(project: mut<Project>, value: string): uint32 {
    return project.builder.rows.constants.add(new TextConstant(value)).position;
}
export function whole(project: mut<Project>, value: uint32): uint32 { return wholeNumber(project.builder, value); }
export function part(project: mut<Project>, constant: uint32): void { project.constants.append(new Id<Constant>(constant)); }
export function aggregate(project: mut<Project>, type: uint32): uint32 {
    const parts = project.builder.rows.pool.run(project.constants);
    project.constants.clear();
    return project.builder.rows.constants.add(new AggregateConstant(typeAt(type), parts)).position;
}
export function moduleConstant(project: mut<Project>, module: uint32, name: string, type: uint32, value: uint32, node: uint32): uint32 {
    const position = project.builder.rows.moduleConstants.count();
    const definition = new Definition(origin(node), moduleAt(module), name);
    project.builder.rows.moduleConstants.append(new ModuleConstant(definition, typeAt(type), new Id<Constant>(value)));
    return position;
}

// A body while it is written.
class Draft {
    code: BodyRows;
    facts: Facts;
    inputs: IdList<Slot>;
    captures: IdList<Slot>;
    taken: IdList<Taken>;
    captured: IdList<Capture>;
    operations: IdList<OperationRow>;

    constructor() {
        this.code = new BodyRows();
        this.facts = new Facts();
        this.inputs = new IdList<Slot>();
        this.captures = new IdList<Slot>();
        this.taken = new IdList<Taken>();
        this.captured = new IdList<Capture>();
        this.operations = new IdList<OperationRow>();
    }
}

export function createDraft(): Draft { return new Draft(); }

function addSlot(draft: mut<Draft>, role: SlotRole, type: uint32, change: boolean): Id<Slot> {
    const content = change ? mutablePassing : ownedPassing;
    return draft.code.slots.add(new Slot(role, typeAt(type), content, null, new Id<ScopeMark>(0)));
}
export function input(draft: mut<Draft>, type: uint32, change: boolean): uint32 {
    const role = new InputSlot(draft.inputs.count());
    const slot = addSlot(draft, role, type, change);
    draft.inputs.append(slot);
    return slot.position;
}
export function captures(draft: mut<Draft>, type: uint32): void {
    const role = new CaptureSlot(draft.captures.count());
    const slot = addSlot(draft, role, type, false);
    draft.captures.append(slot);
}
export function local(draft: mut<Draft>, type: uint32): uint32 { return addSlot(draft, localSlot, type, false).position; }
export function temporary(draft: mut<Draft>, type: uint32): uint32 { return addSlot(draft, temporarySlot, type, false).position; }
export function output(draft: mut<Draft>, type: uint32, change: boolean): uint32 { return addSlot(draft, resultSlot, type, change).position; }

function add(draft: mut<Draft>, node: uint32, operation: Operation): void {
    draft.operations.append(draft.code.operations.add(new OperationRow(origin(node), operation)));
}
function place(draft: mut<Draft>, slot: uint32, type: uint32, target: boolean): Id<Place> {
    let steps = new IdList<Step>();
    if (target) steps.append(draft.code.steps.add(new TargetStep(typeAt(type))));
    const run = draft.code.pool.run(steps);
    return draft.code.places.add(new PlaceRow(slotAt(slot), run, typeAt(type)));
}

export function takeSlot(draft: mut<Draft>, slot: uint32): void { draft.taken.append(draft.code.taken.add(slotAt(slot))); }
export function takeConstant(draft: mut<Draft>, constant: uint32): void {
    draft.taken.append(draft.code.taken.add(new Id<Constant>(constant)));
}
function calls(draft: mut<Draft>, node: uint32, target: Target): void {
    const inputs = draft.code.pool.run(draft.taken);
    draft.taken.clear();
    add(draft, node, new Call(null, target, inputs));
}
// `from` is the value for a new mutex, or the mutex that is locked.
export function locks(draft: mut<Draft>, node: uint32, creates: boolean, type: uint32, from: uint32): void {
    takeSlot(draft, from);
    calls(draft, node, new BuiltInTarget(creates ? builtMutex : builtLock, typeAt(type)));
}
export function callsInstance(draft: mut<Draft>, node: uint32, instance: uint32): void { calls(draft, node, instanceAt(instance)); }
export function callsExternal(draft: mut<Draft>, node: uint32, external: uint32): void { calls(draft, node, new Id<ExternalKey>(external)); }

// Adds the number to itself, with a check.
export function doubles(draft: mut<Draft>, node: uint32, slot: uint32, type: uint32): void {
    const value = place(draft, slot, type, false);
    const result = temporary(draft, type);
    add(draft, node, new Arithmetic(slotAt(result), new NumericOperation(opAdd, domainInt32, modeChecked), value, value));
}

// Replaces what the loan in the slot refers to.
export function replaces(draft: mut<Draft>, node: uint32, slot: uint32, type: uint32, value: uint32): void {
    const target = place(draft, slot, type, true);
    add(draft, node, new Write(target, slotAt(value)));
}
export function reads(draft: mut<Draft>, node: uint32, result: uint32, constant: uint32, type: uint32): void {
    const steps = draft.code.pool.run(new IdList<Step>());
    const source = draft.code.places.add(new PlaceRow(new Id<ModuleConstantKey>(constant), steps, typeAt(type)));
    add(draft, node, new Copy(slotAt(result), source, false));
}
// Builds an arrow that owns the value in `slot`.
export function closes(draft: mut<Draft>, node: uint32, result: uint32, closure: uint32, slot: uint32, type: uint32): void {
    const source = place(draft, slot, type, false);
    draft.captured.append(draft.code.captures.add(new Capture(slotAt(slot), source)));
    const captures = draft.code.pool.run(draft.captured);
    draft.captured.clear();
    add(draft, node, new ClosureBuild(slotAt(result), new Id<ClosureKey>(closure), captures));
}
export function shows(draft: mut<Draft>, node: uint32, result: uint32, delivery: uint32, value: uint32): void {
    add(draft, node, new InterfaceBuild(slotAt(result), new Id<DeliveryKey>(delivery), slotAt(value), ownedPassing));
}
export function releases(draft: mut<Draft>, slot: uint32, type: uint32, plain: boolean): void {
    const released = place(draft, slot, type, false);
    draft.facts.releases.add(new Release(released, typeAt(type), always, plain));
}

function finish(draft: owned<Draft>, result: Id<Slot> | null): Verified {
    const root = draft.code.block(draft.operations);
    const inputs = draft.code.pool.run(draft.inputs);
    const captures = draft.code.pool.run(draft.captures);
    const noCode = new BodyRows();
    const code = move(draft.code);
    draft.code = move(noCode);
    const noFacts = new Facts();
    let facts = move(draft.facts);
    draft.facts = move(noFacts);
    plainFacts(facts, code.operations.count());
    return new Verified(new Body(move(code), inputs, captures, result, root), move(facts));
}

// `result` is one more than the position of a slot, or zero.
function signature(project: mut<Project>, draft: Draft, result: uint32): CallSignature {
    let inputs = new IdList<Input>();
    for (let position: uint32 = 0; position < draft.inputs.count(); position += 1) {
        const slot = draft.code.slots.at(draft.inputs.at(position));
        inputs.append(project.builder.rows.inputs.add(new Input(slot.type, slot.content)));
    }
    const run = project.builder.rows.pool.run(inputs);
    const empty = typeAt(nothing(project.builder));
    const binding = project.builder.types.ownedBinding();
    if (result === 0) return new CallSignature(run, empty, ownedPassing, binding);
    const slot = draft.code.slots.at(slotAt(result - 1));
    return new CallSignature(run, slot.type, slot.content, binding);
}

export function instance(project: mut<Project>, draft: owned<Draft>, definition: Definition, result: uint32, task: boolean): uint32 {
    const header = signature(project, draft, result);
    const position = project.builder.rows.instances.count();
    const slot = result === 0 ? null : slotAt(result - 1);
    project.builder.rows.instances.append(new Instance(definition, task ? taskForm : ordinaryForm, header, finish(move(draft), slot)));
    return position;
}
export function define(module: uint32, name: string, node: uint32): Definition {
    return new Definition(origin(node), moduleAt(module), name);
}
export function closure(project: mut<Project>, draft: owned<Draft>, node: uint32): uint32 {
    const header = signature(project, draft, 0);
    const position = project.builder.rows.closures.count();
    project.builder.rows.closures.append(new Closure(origin(node), ordinaryForm, header, finish(move(draft), null)));
    return position;
}

// An external function without a result, with one input that is a loan for change if `change` is true.
export function external(project: mut<Project>, definition: Definition, revision: string, start: uint32, change: boolean): uint32 {
    let draft = new Draft();
    const type = int32(project.builder);
    if (change) input(draft, type, true);
    const header = signature(project, draft, 0);
    const rules = new ExternalRules(revision, start, createList<ParameterRule>(), new OperationEffects(false, true, false, null, false));
    const position = project.builder.rows.externals.count();
    project.builder.rows.externals.append(new External(definition, header, move(rules)));
    return position;
}

export function entry(project: mut<Project>, root: uint32, name: string, instance: uint32): uint32 {
    return project.builder.rows.entries.add(new EntryRow(moduleAt(root), name, instanceAt(instance))).position;
}
export function starts(project: mut<Project>, instance: uint32): void { project.main = instanceAt(instance); }

// What the caller selects.
class Choices {
    exports: List<ExportChoice>;
    bindings: List<ExternalBinding>;

    constructor() {
        this.exports = createList<ExportChoice>();
        this.bindings = createList<ExternalBinding>();
    }
}

export function createChoices(): Choices { return new Choices(); }
export function chooseName(choices: mut<Choices>, root: uint32, name: string): void {
    appendRow<ExportChoice>(choices.exports, new ExportName(moduleAt(root), name));
}
export function chooseEntry(choices: mut<Choices>, entry: uint32): void { appendRow<ExportChoice>(choices.exports, new Id<Entry>(entry)); }

export function evidence(artifact: string, closure: string, run: string, inert: boolean, worker: boolean): LoadingEvidence {
    return new LoadingEvidence(artifact, closure, run, inert, worker ? profileWorker : profileMain);
}
export function provider(specifier: string, symbol: string, locations: boolean): ProviderFunction {
    return new ProviderFunction(specifier, symbol, locations ? conventionLocations : conventionValues);
}
export function bind(choices: mut<Choices>, external: uint32, revision: string, target: ProviderFunction, proof: LoadingEvidence): void {
    appendRow(choices.bindings, new ExternalBinding(new Id<ExternalKey>(external), revision, target, proof));
}

export function emit(project: owned<Project>, choices: owned<Choices>, worker: boolean): JavaScriptEmission {
    const noTypes = new Types();
    const types = move(project.builder.types);
    project.builder.types = move(noTypes);
    const noRows = new ProgramRows();
    const rows = move(project.builder.rows);
    project.builder.rows = move(noRows);
    const noSites = new Table<Node, Site>();
    const sites = move(project.sites);
    project.sites = move(noSites);
    const program = new Program(move(types), move(rows), move(sites), project.main);
    const noExports = createList<ExportChoice>();
    const exports = move(choices.exports);
    choices.exports = move(noExports);
    const noBindings = createList<ExternalBinding>();
    const bindings = move(choices.bindings);
    choices.bindings = move(noBindings);
    return emitProject(program, new JavaScriptOptions(move(exports), move(bindings), worker ? profileWorker : profileMain), emitModule);
}
