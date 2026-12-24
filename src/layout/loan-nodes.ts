import { Id } from "@base/id";
import { type Uint32Vector, zeros } from "@base/uint32-vector";
import type { TypeRow, TypeId } from "@types/type-rows";
import { PairIndex } from "@base/pair-index";
import type { DeliveryKey, InstanceId } from "@core/key";
import type { Field } from "@core/layout";
import type { Program } from "@program/program";
import { kindCallable } from "@types/domains";
import type { mut, uint32 } from "@platform/core";
import { type BodyList, SlotSpace } from "@program/body-list";

// Numbers every storage that can hold a loan for change.
export class LoanNodes {
    readonly slots: SlotSpace;
    // Everything that code outside the program defines.
    readonly outside: uint32;
    private readonly fields: uint32;
    private functions: Uint32Vector;
    private members: PairIndex;
    private views: Uint32Vector;
    count: uint32;

    constructor(program: Program, bodies: BodyList) {
        this.slots = new SlotSpace(program, bodies);
        this.outside = this.slots.count;
        this.fields = this.outside + 1;
        this.count = this.fields + program.rows.fields.count();
        this.functions = zeros(program.types.count());
        this.views = zeros(program.types.count());
        this.members = new PairIndex();
    }

    private reserve(this: mut<LoanNodes>, count: uint32): uint32 {
        const first = this.count;
        this.count += count;
        return first;
    }

    field(id: Id<Field>): uint32 { return this.fields + id.position; }

    // The nodes of a function type: its inputs, then its result.
    addFunctions(this: mut<LoanNodes>, program: Program): void {
        for (let position: uint32 = 0; position < program.types.count(); position += 1) {
            const type = new Id<TypeRow>(position);
            if (!program.types.kind(type).same(kindCallable)) continue;
            const first = this.reserve(program.types.parameterCount(type) + 1);
            this.functions.replace(position, first);
        }
    }

    functionInput(type: TypeId, position: uint32): uint32 { return this.functions.at(type.position) + position; }
    functionResult(program: Program, type: TypeId): uint32 {
        return this.functions.at(type.position) + program.types.parameterCount(type);
    }

    // The nodes of an interface: the value it shows, and for each member its inputs, then its result.
    addViews(this: mut<LoanNodes>, program: Program): void {
        for (let position: uint32 = 0; position < program.rows.deliveries.count(); position += 1) {
            const delivery = program.rows.deliveries.at(new Id<DeliveryKey>(position));
            const seen = delivery.seen.position;
            if (this.views.at(seen) === 0) {
                const view = this.reserve(1);
                this.views.replace(seen, view);
            }
            for (let member: uint32 = 0; member < delivery.functions.count; member += 1) {
                if (this.members.lookup(seen, member) !== null) continue;
                const width = this.width(program, program.rows.pool.at(delivery.functions, member));
                const first = this.reserve(width);
                this.members.insert(seen, member, first);
            }
        }
    }

    private width(program: Program, instance: InstanceId): uint32 {
        return program.rows.instances.at(instance).signature.inputs.count + 1;
    }

    view(type: TypeId): uint32 { return this.views.at(type.position); }

    // Null if no class is seen through this interface. Then no call can happen.
    member(type: TypeId, member: uint32): uint32 | null { return this.members.lookup(type.position, member); }
}
