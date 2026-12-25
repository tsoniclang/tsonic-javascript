import { Id } from "@base/identity/id";
import type { IdList } from "@base/identity/list";
import { AbsentConstant, AggregateConstant, CallableConstant, type ChangedElement, type Constant, type ConstantId, FilledConstant,
    ScalarConstant, TextConstant } from "@core/storage/constant";
import type { Delivery } from "@core/storage/delivery";
import type { Closure, Instance } from "@core/bodies/function";
import type { ClosureId, DeliveryId, InstanceId, InstanceKey, ModuleConstantId } from "@core/storage/key";
import type { Cleanup, CleanupPart, Field } from "@core/storage/layout";
import type { Run } from "@core/storage/run";
import type { Verified } from "@core/bodies/verified";
import { Account } from "@evaluate/state/account";
import { Machine } from "@evaluate/state/machine";
import { Escaped, type Outcome, Produced, Prohibited, Refused } from "@evaluate/state/outcome";
import { constantOf } from "@evaluate/control/result";
import { run } from "@evaluate/control/run";
import type { ConstantRows, Source } from "@evaluate/state/source";
import { type borrow, is, move, type mut, type owned, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import type { Descriptions } from "@types/rows/described";
import type { Types } from "@types/formation/formation";
import type { Quotations } from "@types/formation/quotations";
import type { TypeId } from "@types/rows/type-rows";
import type { Builder } from "../program/build.js";

// The rows of the test program. Everything is ready.
class Rows implements Source, ConstantRows {
    private builder: Builder;
    private body: InstanceId;

    constructor(builder: owned<Builder>, body: uint32) {
        this.builder = move(builder);
        this.body = new Id<InstanceKey>(body);
    }

    request(): borrow<Verified, this> { return this.builder.rows.instances.at(this.body).code; }
    operand(): boolean { return false; }
    ready(instance: InstanceId): boolean { return instance.position < this.builder.rows.instances.count(); }
    instance(id: InstanceId): borrow<Instance, this> { return this.builder.rows.instances.at(id); }
    closure(id: ClosureId): borrow<Closure, this> { return this.builder.rows.closures.at(id); }
    constant(id: ModuleConstantId): ConstantId | null { return this.builder.rows.moduleConstants.at(id).value; }
    value(id: ConstantId): Constant { return this.builder.rows.constants.at(id); }
    fieldsOf(type: TypeId): Run<Field> | null { return this.builder.rows.fieldsOf(type); }
    shared(type: TypeId): boolean {
        const layout = this.builder.rows.classLayout(type);
        return layout !== null && layout.form.reference;
    }
    cleanup(type: TypeId): Cleanup | null { return this.builder.rows.cleanup(type); }
    delivery(id: DeliveryId): Delivery { return this.builder.rows.deliveries.at(id); }
    field(run: Run<Field>, position: uint32): Field { return this.builder.rows.fields.at(this.builder.rows.pool.at(run, position)); }
    part(run: Run<CleanupPart>, position: uint32): CleanupPart {
        return this.builder.rows.parts.at(this.builder.rows.pool.at(run, position));
    }
    component(run: Run<Constant>, position: uint32): ConstantId { return this.builder.rows.pool.at(run, position); }
    change(run: Run<ChangedElement>, position: uint32): ChangedElement {
        return this.builder.rows.changes.at(this.builder.rows.pool.at(run, position));
    }
    target(delivery: Delivery, position: uint32): InstanceId { return this.builder.rows.pool.at(delivery.functions, position); }
    className(type: TypeId): string { return this.builder.rows.className(type); }
    descriptions(): borrow<Descriptions, this> { return this.builder.rows.descriptions; }
    quotations(): borrow<Quotations, this> { return this.builder.types.quoted.rows; }
    types(): borrow<Types, this> { return this.builder.types; }

    addConstant(this: mut<Rows>, row: Constant): ConstantId { return this.builder.rows.constants.add(row); }
    addChange(this: mut<Rows>, row: ChangedElement): Id<ChangedElement> { return this.builder.rows.changes.add(row); }
    components(this: mut<Rows>, ids: IdList<Constant>): Run<Constant> { return this.builder.rows.pool.run(ids); }
    changes(this: mut<Rows>, ids: IdList<ChangedElement>): Run<ChangedElement> { return this.builder.rows.pool.run(ids); }
}

// One evaluation as Node drives it.
export class Session {
    rows: Rows;
    machine: Machine;
    account: Account;
    outcome: Outcome | null;
    constant: ConstantId | null;

    constructor(rows: owned<Rows>, account: owned<Account>) {
        this.rows = move(rows);
        this.machine = new Machine();
        this.account = move(account);
        this.outcome = null;
        this.constant = null;
    }
}

// Evaluates a function of the program.
export function begin(builder: owned<Builder>, body: uint32, account: owned<Account>): Session {
    return new Session(new Rows(move(builder), body), move(account));
}
export function createAccount(steps: uint32, frames: uint32, bytes: uint32): Account { return new Account(steps, frames, bytes); }

function label(outcome: Outcome): string {
    if (is<Produced>(outcome)) return "produced";
    if (is<Prohibited>(outcome)) return "prohibited";
    if (is<Escaped>(outcome)) return "escaped";
    return is<Refused>(outcome) ? "refused" : "needed";
}

// Runs to the next outcome and gives its name.
export function go(session: mut<Session>): string {
    const outcome = run(session.machine, session.rows, session.account);
    session.outcome = outcome;
    return label(outcome);
}

export function usedSteps(session: Session): uint32 { return session.account.usedSteps(); }
export function fault(session: Session): string {
    const outcome = session.outcome;
    if (is<Escaped>(outcome)) return outcome.fault.label;
    if (is<Refused>(outcome)) return outcome.shortage.resource.label;
    return "";
}

// Makes the constant of a produced value, and gives the name of the outcome.
export function store(session: mut<Session>): string {
    const produced = session.outcome;
    if (!is<Produced>(produced)) throw new Error("There is no value");
    const result = constantOf(session.machine.memory, session.rows, session.account, produced);
    if (is<Prohibited>(result)) {
        session.outcome = result;
        return "prohibited";
    }
    if (is<Refused>(result)) {
        session.outcome = result;
        return "refused";
    }
    session.constant = result;
    return "stored";
}
export function stored(session: Session): uint32 {
    const constant = session.constant;
    if (constant === null) throw new Error("There is no constant");
    return constant.position;
}

// Reading a constant.
function at(session: Session, id: uint32): Constant { return session.rows.value(new Id<Constant>(id)); }
export function form(session: Session, id: uint32): string {
    const row = at(session, id);
    if (is<ScalarConstant>(row)) return "scalar";
    if (is<TextConstant>(row)) return "text";
    if (is<AbsentConstant>(row)) return "absent";
    if (is<AggregateConstant>(row)) return "aggregate";
    return is<FilledConstant>(row) ? "filled" : "function";
}
export function typeOf(session: Session, id: uint32): uint32 {
    const row = at(session, id);
    if (is<ScalarConstant>(row)) return row.type.position;
    if (is<AbsentConstant>(row)) return row.type.position;
    if (is<AggregateConstant>(row)) return row.type.position;
    if (is<FilledConstant>(row)) return row.type.position;
    return is<CallableConstant>(row) ? row.type.position : 0xffff_ffff;
}
export function high(session: Session, id: uint32): uint32 {
    const row = at(session, id);
    return is<ScalarConstant>(row) ? row.value.bits.high : 0;
}
export function low(session: Session, id: uint32): uint32 {
    const row = at(session, id);
    return is<ScalarConstant>(row) ? row.value.bits.low : 0;
}
export function partCount(session: Session, id: uint32): uint32 {
    const row = at(session, id);
    if (is<AggregateConstant>(row)) return row.components.count;
    return is<FilledConstant>(row) ? row.changes.count : 0;
}
export function partAt(session: Session, id: uint32, position: uint32): uint32 {
    const row = at(session, id);
    if (is<AggregateConstant>(row)) return session.rows.component(row.components, position).position;
    return is<FilledConstant>(row) ? session.rows.change(row.changes, position).value.position : 0;
}
export function changeAt(session: Session, id: uint32, position: uint32): uint32 {
    const row = at(session, id);
    return is<FilledConstant>(row) ? session.rows.change(row.changes, position).position : 0;
}
