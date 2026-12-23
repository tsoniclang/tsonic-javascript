import { Id } from "@base/id";
import { Uint32Vector, zeros } from "@base/uint32-vector";
import type { TypeId } from "@types/type-rows";
import { type List, rowAt } from "@platform/list";
import type { BodyRows } from "@core/body";
import { ClosureBuild, InterfaceBuild } from "@core/build";
import { Call, SlotTarget, type Target, ValueTarget } from "@core/call";
import { CallableConstant, type Constant } from "@core/constant";
import type { DeliveryKey, ExternalKey, InstanceId, InstanceKey } from "@core/key";
import type { OperationRow } from "@core/operation";
import { ElementStep, FieldStep, type Place, type PlaceId, SharedStep, type Taken, TargetStep } from "@core/place";
import { type Slot, SlotUse, CaptureSlot, temporarySlot } from "@core/slot";
import { Borrow, Move, Write } from "@core/transfer";
import type { Entry } from "@program/boundary";
import type { Program } from "@program/program";
import { type borrow, Error, is, move, type mut, type uint32 } from "@platform/core";
import type { BodyList } from "@program/body-list";
import { Keys, keyVaries } from "./key.js";
import { LoanGraph } from "./loan-graph.js";
import { LoanNodes } from "./loan-nodes.js";
import type { PlaceLoans } from "./loan-place.js";
import { fieldAt, stepAt, storageDepth, typeAfter } from "./place.js";
import type { Shapes } from "./shape.js";

const nowhere: uint32 = 0xffff_ffff;

// One body, while its operations are read.
class LoanBody {
    readonly program: borrow<Program, program>;
    readonly shapes: borrow<Shapes, shapes>;
    readonly bodies: borrow<BodyList, bodies>;
    readonly rows: borrow<BodyRows, program>;
    readonly body: uint32;
    readonly names: borrow<PlaceLoans, names>;

    constructor(program: Program, shapes: Shapes, bodies: BodyList, names: PlaceLoans, body: uint32) {
        this.program = program;
        this.shapes = shapes;
        this.bodies = bodies;
        this.rows = bodies.code(program, body).body.rows;
        this.body = body;
        this.names = names;
    }

    slot(id: Id<Slot>): Slot { return this.rows.slots.at(id); }

    rootType(place: Place): TypeId {
        const root = place.root;
        return is<Id<Slot>>(root) ? this.slot(root).type : this.program.rows.moduleConstants.at(root).type;
    }
}

// The slots into which the body puts another value. A capture among them is a variable like any other.
function storedSlots(rows: BodyRows): Uint32Vector {
    let result = zeros(rows.slots.count());
    for (let position: uint32 = 0; position < rows.operations.count(); position += 1) {
        const operation = rows.operations.at(new Id<OperationRow>(position)).operation;
        if (!is<Write>(operation)) continue;
        const place = rows.places.at(operation.place);
        const root = place.root;
        if (is<Id<Slot>>(root) && place.steps.count === 0) result.replace(root.position, 1);
    }
    return move(result);
}

// Reads every operation of a program that makes, passes on or uses a loan for change.
export class LoanScan {
    nodes: LoanNodes;
    graph: LoanGraph;
    keys: Keys;
    // A slot, and the temporary with a loan of the whole slot.
    lentSlots: Uint32Vector;
    lentTo: Uint32Vector;

    constructor(program: Program, bodies: BodyList) {
        let nodes = new LoanNodes(program, bodies);
        nodes.addFunctions(program);
        nodes.addViews(program);
        this.graph = new LoanGraph(nodes.count);
        this.nodes = move(nodes);
        this.keys = new Keys();
        this.lentSlots = new Uint32Vector(0xffff_ffff);
        this.lentTo = new Uint32Vector(0xffff_ffff);
        const outside = this.nodes.outside;
        this.graph.need(outside);
        this.graph.key(outside, keyVaries);
    }

    // The storage of the loan that a `TargetStep` at this position follows.
    private holder(at: LoanBody, place: Place, position: uint32): uint32 {
        if (position !== 0) return this.stored(at, place, position);
        const root = place.root;
        if (!is<Id<Slot>>(root)) throw new Error("A constant holds no loan");
        return this.nodes.slots.at(at.body, root);
    }

    // The node of the field that is reached after this many steps.
    private stored(at: LoanBody, place: Place, count: uint32): uint32 {
        const step = stepAt(at.rows, place, count - 1);
        if (!is<FieldStep>(step)) throw new Error("Only a slot or a field holds a loan");
        const type = typeAfter(at.rows, place, count - 1, at.rootType(place));
        return this.nodes.field(fieldAt(at.program, at.shapes, type, step.position));
    }

    // The node of a place that itself holds a loan for change.
    private loanAt(at: LoanBody, id: PlaceId): uint32 {
        const place = at.rows.places.at(id);
        const root = place.root;
        if (place.steps.count === 0) {
            return is<Id<Slot>>(root) && at.slot(root).content.mutable() ? this.nodes.slots.at(at.body, root) : nowhere;
        }
        const last = stepAt(at.rows, place, place.steps.count - 1);
        if (!is<FieldStep>(last)) return nowhere;
        const type = typeAfter(at.rows, place, place.steps.count - 1, at.rootType(place));
        const field = fieldAt(at.program, at.shapes, type, last.position);
        return at.program.rows.fields.at(field).content.mutable() ? this.nodes.field(field) : nowhere;
    }

    // The node of a value that is a loan for change.
    private value(at: LoanBody, value: Taken): uint32 {
        return is<Id<Slot>>(value) && at.slot(value).content.mutable() ? this.nodes.slots.at(at.body, value) : nowhere;
    }

    private pass(this: mut<LoanScan>, from: uint32, to: uint32): void {
        if (from !== nowhere && to !== nowhere) this.graph.flow(from, to);
    }

    // A new loan of a place.
    private lend(this: mut<LoanScan>, at: LoanBody, borrowed: Borrow): void {
        const place = at.rows.places.at(borrowed.place);
        const node = this.nodes.slots.at(at.body, borrowed.result);
        const type = at.rootType(place);
        const depth = storageDepth(at.rows, at.shapes, place, type);
        // It has no address itself. The loan that the place goes through can need one.
        if (at.names.at(borrowed.result) !== null && (depth === 0 || !is<TargetStep>(stepAt(at.rows, place, depth - 1)))) return;
        if (depth === 0) {
            const root = place.root;
            if (!is<Id<Slot>>(root)) throw new Error("A constant cannot be changed");
            const lent = this.nodes.slots.at(at.body, root);
            this.lentSlots.append(lent);
            this.lentTo.append(node);
            const key = this.keys.constant("0");
            this.graph.key(node, key);
            return;
        }
        const last = stepAt(at.rows, place, depth - 1);
        if (is<TargetStep>(last)) {
            const holder = this.holder(at, place, depth - 1);
            this.graph.flow(holder, node);
        } else if (is<FieldStep>(last)) {
            const field = fieldAt(at.program, at.shapes, typeAfter(at.rows, place, depth - 1, type), last.position);
            const key = this.keys.constant(at.program.rows.fields.at(field).name);
            this.graph.key(node, key);
        } else {
            const key = is<ElementStep>(last) ? keyVaries : this.keys.constant(is<SharedStep>(last) ? last.name : "value");
            this.graph.key(node, key);
        }
    }

    private write(this: mut<LoanScan>, at: LoanBody, write: Write): void {
        const stored = this.loanAt(at, write.place);
        if (stored !== nowhere) {
            const value = this.value(at, write.value);
            this.pass(value, stored);
            return;
        }
        const place = at.rows.places.at(write.place);
        const depth = storageDepth(at.rows, at.shapes, place, at.rootType(place));
        if (depth === 0 || !is<TargetStep>(stepAt(at.rows, place, depth - 1))) return;
        const holder = this.holder(at, place, depth - 1);
        this.graph.replace(holder);
    }

    // The node of an input of the function that a call reaches.
    private input(at: LoanBody, call: Call, position: uint32): uint32 {
        const target = call.target;
        if (is<Id<InstanceKey>>(target)) return this.nodes.slots.listed(at.program, at.bodies, target.position, false, position);
        if (is<Id<ExternalKey>>(target)) return this.nodes.outside;
        if (is<ValueTarget>(target)) return this.nodes.functionInput(this.takenType(at, target.callee), position);
        return is<SlotTarget>(target) ? this.member(at, call, target, position) : nowhere;
    }

    private member(at: LoanBody, call: Call, target: SlotTarget, position: uint32): uint32 {
        const receiver = at.rows.taken.at(at.rows.pool.at(call.inputs, 0));
        const first = this.nodes.member(this.takenType(at, receiver), target.position);
        return first === null ? nowhere : first + position;
    }

    takenType(at: LoanBody, value: Taken): TypeId {
        if (is<Id<Slot>>(value)) return at.slot(value).type;
        const constant = at.program.rows.constants.at(value);
        if (!is<CallableConstant>(constant)) throw new Error("Expected a function");
        return constant.type;
    }

    private output(at: LoanBody, target: Target): uint32 {
        if (is<Id<InstanceKey>>(target)) return this.result(at, at.bodies.instance(target));
        if (is<Id<ExternalKey>>(target)) return this.nodes.outside;
        return is<ValueTarget>(target) ? this.nodes.functionResult(at.program, this.takenType(at, target.callee)) : nowhere;
    }

    // The node of the result of a body.
    private result(at: LoanBody, body: uint32): uint32 {
        const gives = at.bodies.code(at.program, body).body.result !== null;
        return gives ? this.nodes.slots.result(at.program, at.bodies, body) : nowhere;
    }

    private call(this: mut<LoanScan>, at: LoanBody, call: Call): void {
        // A function gets the loan inside an interface value. The node of the interface passes it on.
        const start: uint32 = is<SlotTarget>(call.target) ? 1 : 0;
        for (let position = start; position < call.inputs.count; position += 1) {
            const value = this.value(at, at.rows.taken.at(at.rows.pool.at(call.inputs, position)));
            if (value === nowhere) continue;
            const input = this.input(at, call, position);
            this.pass(value, input);
        }
        const slot = call.result;
        if (slot === null || !at.slot(slot).content.mutable()) return;
        const node = this.nodes.slots.at(at.body, slot);
        const target = call.target;
        // The result of a member follows its inputs.
        const source = is<SlotTarget>(target) ? this.member(at, call, target, call.inputs.count) : this.output(at, target);
        this.pass(source, node);
    }

    private closure(this: mut<LoanScan>, at: LoanBody, build: ClosureBuild): void {
        const body = at.bodies.closure(build.body);
        for (let position: uint32 = 0; position < build.captures.count; position += 1) {
            const capture = at.rows.captures.at(at.rows.pool.at(build.captures, position));
            const value = this.value(at, capture.value);
            const captured = this.nodes.slots.listed(at.program, at.bodies, body, true, position);
            this.pass(value, captured);
        }
        this.share(at, at.slot(build.result).type, body);
    }

    // A body that is used as a value has the convention of the function type.
    private share(this: mut<LoanScan>, at: LoanBody, type: TypeId, body: uint32): void {
        const count = at.program.types.parameterCount(type);
        for (let position: uint32 = 0; position < count; position += 1) {
            const input = this.nodes.slots.listed(at.program, at.bodies, body, false, position);
            const shared = this.nodes.functionInput(type, position);
            this.graph.unify(shared, input);
        }
        const result = this.result(at, body);
        if (result === nowhere) return;
        const shared = this.nodes.functionResult(at.program, type);
        this.graph.unify(shared, result);
    }

    private roles(this: mut<LoanScan>, at: LoanBody): void {
        const stored = storedSlots(at.rows);
        for (let position: uint32 = 0; position < at.rows.slots.count(); position += 1) {
            const id = new Id<Slot>(position);
            const role = at.slot(id).role;
            const node = this.nodes.slots.at(at.body, id);
            if (is<CaptureSlot>(role) && stored.at(position) === 0) this.graph.capture(node);
            else if (at.names.at(id) !== null) this.graph.place(node);
            else if (is<SlotUse>(role) && role.same(temporarySlot)) this.graph.temporary(node);
        }
    }

    private operations(this: mut<LoanScan>, at: LoanBody): void {
        for (let position: uint32 = 0; position < at.rows.operations.count(); position += 1) {
            const operation = at.rows.operations.at(new Id<OperationRow>(position)).operation;
            if (is<Borrow>(operation)) {
                if (operation.access.mutable()) this.lend(at, operation);
            } else if (is<Move>(operation)) {
                const source = this.loanAt(at, operation.place);
                const result = this.nodes.slots.at(at.body, operation.result);
                this.pass(source, result);
            } else if (is<Write>(operation)) this.write(at, operation);
            else if (is<Call>(operation)) this.call(at, operation);
            else if (is<ClosureBuild>(operation)) this.closure(at, operation);
            else if (is<InterfaceBuild>(operation)) {
                this.view(at, operation);
            }
        }
    }

    // A value that is not a loan for change is put into an array if the functions need an address.
    private view(this: mut<LoanScan>, at: LoanBody, build: InterfaceBuild): void {
        const view = this.nodes.view(at.slot(build.result).type);
        const value = this.value(at, build.value);
        this.pass(value, view);
        if (value !== nowhere) return;
        const key = this.keys.constant("0");
        this.graph.key(view, key);
    }

    read(this: mut<LoanScan>, program: Program, shapes: Shapes, bodies: BodyList, names: List<PlaceLoans>): void {
        for (let body: uint32 = 0; body < bodies.count; body += 1) {
            const at = new LoanBody(program, shapes, bodies, rowAt(names, body), body);
            this.roles(at);
            this.operations(at);
        }
        if (bodies.count === 0) return;
        const at = new LoanBody(program, shapes, bodies, rowAt(names, 0), 0);
        this.values(at);
        this.views(at);
        this.entries(at);
    }

    private values(this: mut<LoanScan>, at: LoanBody): void {
        for (let position: uint32 = 0; position < at.program.rows.constants.count(); position += 1) {
            const constant = at.program.rows.constants.at(new Id<Constant>(position));
            if (!is<CallableConstant>(constant)) continue;
            const target = constant.target;
            if (is<Id<InstanceKey>>(target)) this.share(at, constant.type, at.bodies.instance(target));
            else this.outside(at, constant.type);
        }
    }

    private outside(this: mut<LoanScan>, at: LoanBody, type: TypeId): void {
        const last = at.program.types.parameterCount(type);
        for (let position: uint32 = 0; position <= last; position += 1) {
            const shared = this.nodes.functionInput(type, position);
            const outside = this.nodes.outside;
            this.graph.unify(shared, outside);
        }
    }

    private views(this: mut<LoanScan>, at: LoanBody): void {
        for (let position: uint32 = 0; position < at.program.rows.deliveries.count(); position += 1) {
            const delivery = at.program.rows.deliveries.at(new Id<DeliveryKey>(position));
            for (let member: uint32 = 0; member < delivery.functions.count; member += 1) {
                const first = this.nodes.member(delivery.seen, member);
                if (first === null) throw new Error("Unknown member");
                this.implementation(at, at.program.rows.pool.at(delivery.functions, member), first);
                const view = this.nodes.view(delivery.seen);
                this.graph.flow(view, first);
            }
        }
    }

    private implementation(this: mut<LoanScan>, at: LoanBody, instance: InstanceId, first: uint32): void {
        const count = at.program.rows.instances.at(instance).signature.inputs.count;
        const body = at.bodies.instance(instance);
        for (let position: uint32 = 0; position < count; position += 1) {
            const input = this.nodes.slots.listed(at.program, at.bodies, body, false, position);
            this.graph.unify(first + position, input);
        }
        const result = this.result(at, body);
        if (result !== nowhere) this.graph.unify(first + count, result);
    }

    // A caller outside the program always gives the key.
    private entries(this: mut<LoanScan>, at: LoanBody): void {
        for (let position: uint32 = 0; position < at.program.rows.entries.count(); position += 1) {
            const instance = at.program.rows.entries.at(new Id<Entry>(position)).instance;
            const count = at.program.rows.instances.at(instance).signature.inputs.count;
            for (let input: uint32 = 0; input < count; input += 1) {
                const node = this.nodes.slots.listed(at.program, at.bodies, instance.position, false, input);
                this.graph.key(node, keyVaries);
            }
            const result = this.result(at, instance.position);
            if (result !== nowhere) this.graph.key(result, keyVaries);
        }
    }
}
