import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { PairIndex } from "@base/pair-index";
import { Uint32Vector } from "@base/uint32-vector";
import type { BodyRows } from "@core/body";
import { ClosureBuild, InterfaceBuild } from "@core/build";
import { builtLock, builtMutex, BuiltInTarget, Call, EvaluationTarget, RequirementTarget } from "@core/call";
import { AggregateConstant, CallableConstant, FilledConstant, type Constant, type ConstantId } from "@core/constant";
import type { ClosureKey, DeliveryId, ExternalId, ExternalKey, InstanceId, InstanceKey, ModuleConstantId } from "@core/key";
import type { OperationRow } from "@core/operation";
import type { Origin } from "@core/origin";
import { Release, type ReleaseStep } from "@core/release";
import type { Slot } from "@core/slot";
import type { Verified } from "@core/verified";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import { type BodyForm, taskForm } from "@core/function";
import type { Program } from "@program/program";
import type { ModuleId, ModuleKey } from "@source/project";
import type { TypeId, TypeRow } from "@types/type-rows";
import { type borrow, is, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Bodies } from "../layout/bodies.js";
import { Marks } from "../layout/graph.js";
import { written } from "../layout/order.js";
import { partType } from "../layout/release.js";
import type { Publication } from "./exports.js";
import { Operands } from "./operands.js";

// What the exported functions need, directly or through other functions. Only this is part of the output.
export class Reach {
    // By function and by module constant: is it used, and is it used in a module other than its own.
    instances: Marks;
    linkedInstances: Marks;
    constants: Marks;
    linkedConstants: Marks;
    // In the order of the first use, with the operation that uses each.
    externals: IdList<ExternalKey>;
    origins: List<Origin>;
    // Each type of `Mutex` that is created or locked, with the first operation that does it.
    mutexes: IdList<TypeRow>;
    mutexOrigins: List<Origin>;
    private knownExternals: Marks;
    private knownMutexes: Marks;
    // Bodies in the order in which they were found, with the module that their code is in.
    private bodies: Uint32Vector;
    private homes: IdList<ModuleKey>;
    // By module: types that it releases, and constants that it builds.
    private released: PairIndex;
    private built: PairIndex;
    private operands: Operands;

    constructor(program: Program, publications: List<Publication>) {
        this.instances = new Marks(program.rows.instances.count());
        this.linkedInstances = new Marks(program.rows.instances.count());
        this.constants = new Marks(program.rows.moduleConstants.count());
        this.linkedConstants = new Marks(program.rows.moduleConstants.count());
        this.externals = new IdList<ExternalKey>();
        this.origins = createList<Origin>();
        this.mutexes = new IdList<TypeRow>();
        this.mutexOrigins = createList<Origin>();
        this.knownExternals = new Marks(program.rows.externals.count());
        this.knownMutexes = new Marks(program.types.count());
        this.bodies = new Uint32Vector(0xffff_ffff);
        this.homes = new IdList<ModuleKey>();
        this.released = new PairIndex();
        this.built = new PairIndex();
        this.operands = new Operands();
        for (let position: uint32 = 0; position < rowCount(publications); position += 1) {
            const row = rowAt(publications, position);
            this.instance(program, row.module, row.instance);
        }
        const bodies = new Bodies(program);
        for (let position: uint32 = 0; position < this.bodies.count(); position += 1) {
            const body = this.bodies.at(position);
            const home = this.homes.at(position);
            this.body(program, bodies, home, body);
        }
    }

    private instance(this: mut<Reach>, program: Program, from: ModuleId, id: InstanceId): void {
        const home = program.rows.instances.at(id).module;
        if (!home.same(from)) this.linkedInstances.set(id.position, 1);
        if (this.instances.at(id.position) !== 0) return;
        this.instances.set(id.position, 1);
        this.bodies.append(id.position);
        this.homes.append(home);
    }

    private external(this: mut<Reach>, id: ExternalId, origin: Origin): void {
        if (this.knownExternals.at(id.position) !== 0) return;
        this.knownExternals.set(id.position, 1);
        this.externals.append(id);
        appendRow(this.origins, origin);
    }

    private resource(this: mut<Reach>, target: BuiltInTarget, origin: Origin): void {
        const used = target.operation.same(builtMutex) || target.operation.same(builtLock);
        if (!used || this.knownMutexes.at(target.type.position) !== 0) return;
        this.knownMutexes.set(target.type.position, 1);
        this.mutexes.append(target.type);
        appendRow(this.mutexOrigins, origin);
    }

    // The module of the constant builds it once, or every module that uses it builds its own.
    private global(this: mut<Reach>, program: Program, from: ModuleId, id: ModuleConstantId, origin: Origin): void {
        const row = program.rows.moduleConstants.at(id);
        this.constants.set(id.position, 1);
        if (!row.module.same(from)) this.linkedConstants.set(id.position, 1);
        this.constant(program, from, row.value, origin);
        this.constant(program, row.module, row.value, origin);
    }

    // Everything inside the constant, in its order.
    private constant(this: mut<Reach>, program: Program, from: ModuleId, id: ConstantId, origin: Origin): void {
        let open = new IdList<Constant>();
        open.append(id);
        while (open.count() !== 0) {
            const next = open.pop();
            if (this.built.insert(from.position, next.position, 0) !== null) continue;
            const row = program.rows.constants.at(next);
            if (is<CallableConstant>(row)) {
                const target = row.target;
                if (is<Id<InstanceKey>>(target)) this.instance(program, from, target);
                else this.external(target, origin);
            } else if (is<AggregateConstant>(row)) {
                const components = row.components;
                for (let position = components.count; position > 0; position -= 1) open.append(program.rows.pool.at(components, position - 1));
            } else if (is<FilledConstant>(row)) {
                const changes = row.changes;
                for (let position = changes.count; position > 0; position -= 1) {
                    open.append(program.rows.changes.at(program.rows.pool.at(changes, position - 1)).value);
                }
            }
        }
    }

    // The hooks of the type and of everything inside it.
    private release(this: mut<Reach>, program: Program, from: ModuleId, type: TypeId): void {
        let open = new IdList<TypeRow>();
        open.append(type);
        while (open.count() !== 0) {
            const next = open.pop();
            if (this.released.insert(from.position, next.position, 0) !== null) continue;
            const cleanup = program.rows.cleanup(next);
            if (cleanup === null) continue;
            const hook = cleanup.hook;
            if (hook !== null) this.instance(program, from, hook);
            for (let position = cleanup.parts.count; position > 0; position -= 1) {
                open.append(partType(program.rows.parts.at(program.rows.pool.at(cleanup.parts, position - 1))));
            }
        }
    }

    private body(this: mut<Reach>, program: Program, bodies: Bodies, from: ModuleId, body: uint32): void {
        const code = bodies.code(program, body);
        const rows: borrow<BodyRows> = code.body.rows;
        const order = written(rows, code.body.root);
        for (let position: uint32 = 0; position < order.count(); position += 1) {
            this.operation(program, rows, from, rows.operations.at(order.at(position)));
        }
        this.releases(program, from, code);
        if (formOf(program, bodies, body).same(taskForm)) this.outcome(program, from, code);
    }

    private releases(this: mut<Reach>, program: Program, from: ModuleId, code: Verified): void {
        for (let position: uint32 = 0; position < code.facts.releases.count(); position += 1) {
            const step = code.facts.releases.at(new Id<ReleaseStep>(position));
            if (is<Release>(step) && !step.plain) this.release(program, from, step.type);
        }
    }

    // A task releases a result that nobody received.
    private outcome(this: mut<Reach>, program: Program, from: ModuleId, code: Verified): void {
        const result = code.body.result;
        if (result === null) return;
        const slot = code.body.rows.slots.at(result);
        if (slot.content.owned()) this.release(program, from, slot.type);
    }

    private operation(this: mut<Reach>, program: Program, rows: BodyRows, from: ModuleId, row: OperationRow): void {
        const operation = row.operation;
        if (is<Call>(operation)) {
            const target = operation.target;
            if (is<Id<InstanceKey>>(target)) this.instance(program, from, target);
            else if (is<Id<ExternalKey>>(target)) this.external(target, row.origin);
            else if (is<BuiltInTarget>(target)) this.resource(target, row.origin);
            else if (is<RequirementTarget>(target) || is<EvaluationTarget>(target)) throw new Error("An open call in a program");
        } else if (is<ClosureBuild>(operation)) this.closure(program, rows, from, operation);
        else if (is<InterfaceBuild>(operation)) this.delivery(program, from, operation.delivery);
        this.operands.read(rows, operation);
        for (let position: uint32 = 0; position < this.operands.values.count(); position += 1) {
            const value = this.operands.values.at(position);
            this.constant(program, from, value, row.origin);
        }
        for (let position: uint32 = 0; position < this.operands.globals.count(); position += 1) {
            const global = this.operands.globals.at(position);
            this.global(program, from, global, row.origin);
        }
    }

    // The function is written where it is built. It releases what it owns.
    private closure(this: mut<Reach>, program: Program, rows: BodyRows, from: ModuleId, build: ClosureBuild): void {
        const body = program.rows.instances.count() + build.body.position;
        this.bodies.append(body);
        this.homes.append(from);
        for (let position: uint32 = 0; position < build.captures.count; position += 1) {
            const value = rows.captures.at(rows.pool.at(build.captures, position)).value;
            if (!is<Id<Slot>>(value)) continue;
            const slot = rows.slots.at(value);
            if (slot.content.owned()) this.release(program, from, slot.type);
        }
    }

    // The table of a class that is seen through an interface has its functions and its release.
    private delivery(this: mut<Reach>, program: Program, from: ModuleId, id: DeliveryId): void {
        const row = program.rows.deliveries.at(id);
        for (let position: uint32 = 0; position < row.functions.count; position += 1) {
            this.instance(program, from, program.rows.pool.at(row.functions, position));
        }
        this.release(program, from, row.concrete);
    }
}

function formOf(program: Program, bodies: Bodies, body: uint32): BodyForm {
    if (body < bodies.instances) return program.rows.instances.at(new Id<InstanceKey>(body)).form;
    return program.rows.closures.at(new Id<ClosureKey>(body - bodies.instances)).form;
}
