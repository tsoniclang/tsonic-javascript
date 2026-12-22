import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import type { Block } from "@core/block";
import type { Build } from "@core/build";
import { Call } from "@core/call";
import type { Compute } from "@core/compute";
import { BreakExit, Choose, ContinueExit, type Control, Leave, Loop, Protect, ReturnExit, Scope } from "@core/control";
import type { Operation, OperationId } from "@core/operation";
import type { ScopeExit } from "@core/release";
import { type Slot, type SlotId, SlotUse } from "@core/slot";
import type { Transfer } from "@core/transfer";
import { Inputs } from "@program/inputs";
import { type borrow, is, move, type mut, type owned, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import { Binding, type Label } from "../tree/binding.js";
import { Assign, Element, type Expression } from "../tree/expression.js";
import { Caught, Evaluate, Finalized, Protect as Guarded, Raise, Return, type Statement, Variable } from "../tree/statement.js";
import { Routine } from "../tree/routine.js";
import { build, reusesValue } from "./build.js";
import { call, reusesInput } from "./call.js";
import { compute } from "./compute.js";
import { afterTest, branch, choice, headTest, Loops, repeat, separated, stepValue } from "./control.js";
import { type ExpressionId, integer, reference } from "./expression.js";
import type { Frame } from "./frame.js";
import { Homes } from "./homes.js";
import { Outline } from "./outline.js";
import { operand, taken } from "./place.js";
import { needed, Regions } from "./regions.js";
import { assign, declare, hold, keyName } from "./result.js";
import type { Source } from "./source.js";
import { reusesObject, transfer } from "./transfer.js";

// For each operation the slots that are declared before it, as a list through the slots.
class Declarations {
    // One more than a slot, or zero.
    private first: Marks;
    private next: Marks;

    constructor(source: Source, outline: Outline, homes: Homes) {
        const slots = source.code.body.rows.slots.count();
        this.first = new Marks(source.code.body.rows.operations.count());
        this.next = new Marks(slots);
        for (let position = slots; position > 0; position -= 1) {
            const slot = new Id<Slot>(position - 1);
            if (!declared(source, homes, slot)) continue;
            const home = homes.at(slot);
            if (home === null || home.constant) continue;
            const operation = outline.operation(source.code.body.rows, home.spot);
            this.next.set(slot.position, this.first.at(operation.position));
            this.first.set(operation.position, position);
        }
    }

    run(frame: mut<Frame>, source: Source, operation: OperationId): void {
        let link = this.first.at(operation.position);
        while (link !== 0) {
            declare(frame, source, new Id<Slot>(link - 1));
            link = this.next.at(link - 1);
        }
    }
}

// Whether the slot has a variable of its own.
function declared(source: Source, homes: Homes, slot: SlotId): boolean {
    const role = source.slot(slot).role;
    if (!is<SlotUse>(role)) return false;
    if (role.label === "error" || homes.returned(slot)) return false;
    return !source.nested(slot) && homes.read(slot);
}

// A block that is complete: its statements, and the parts of the value that a branch ends with.
class Part {
    statements: IdList<Statement>;
    values: IdList<Expression>;

    constructor(statements: owned<IdList<Statement>>, values: owned<IdList<Expression>>) {
        this.statements = move(statements);
        this.values = move(values);
    }
}

// Translates the operations of one body in their order.
class Writer {
    frame: mut<Frame, frame>;
    private readonly source: borrow<Source, source>;
    private readonly regions: Regions;
    private readonly homes: Homes;
    private readonly declarations: Declarations;
    private inputs: Inputs;
    private loops: Loops;
    // Where a returned loan puts its key.
    private out: Id<Binding> | null;

    constructor(frame: mut<Frame>, source: Source) {
        this.frame = frame;
        this.source = source;
        const outline = new Outline(source.code.body);
        const regions = new Regions(source.code, source.layout.releasing, outline);
        const homes = new Homes(source.code, source.layout, outline, regions);
        this.declarations = new Declarations(source, outline, homes);
        this.homes = move(homes);
        this.regions = move(regions);
        this.inputs = new Inputs();
        this.loops = new Loops(source.code.body.rows.loops.count());
        this.out = null;
    }

    // The parameters. A loan with a key has two, and a returned key has a place after them.
    parameters(this: mut<Writer>): IdList<Binding> {
        let result = new IdList<Binding>();
        const rows = this.source.code.body.inputs;
        for (let position: uint32 = 0; position < rows.count; position += 1) {
            const slot = this.source.code.body.rows.pool.at(rows, position);
            const name = this.source.slot(slot).name;
            const binding = this.frame.link.tree.bindings.add(new Binding(name));
            result.append(binding);
            if (!this.homes.written(slot)) this.frame.settle(binding);
            const value = reference(this.frame.link.tree, binding);
            hold(this.frame, this.source, slot, value);
            if (!this.source.keyed(slot)) continue;
            const second = this.frame.link.tree.bindings.add(new Binding(keyName(name)));
            result.append(second);
            if (!this.homes.written(slot)) this.frame.settle(second);
            const key = reference(this.frame.link.tree, second);
            this.frame.storage.setKey(slot, key);
        }
        const returned = this.source.code.body.result;
        if (returned !== null && this.source.keyed(returned)) {
            const out = this.frame.link.tree.bindings.add(new Binding("key_out"));
            result.append(out);
            this.out = out;
        }
        return move(result);
    }

    block(this: mut<Writer>, block: Block): void {
        for (let position: uint32 = 0; position < block.count; position += 1) {
            const id = this.source.code.body.rows.operation(block, position);
            this.declarations.run(this.frame, this.source, id);
            this.operation(id);
        }
    }

    // Takes the open expressions that the operation uses.
    private take(this: mut<Writer>, id: OperationId): void {
        const source: borrow<Source> = this.source;
        this.inputs.read(source.code.body.rows, source.code.body.rows.operations.at(id).operation);
        let count: uint32 = 0;
        for (let position: uint32 = 0; position < this.inputs.count(); position += 1) {
            const slot = this.inputs.at(position).slot;
            if (!source.nested(slot)) continue;
            count += 1;
            if (source.keyed(slot)) count += 1;
        }
        this.frame.take(count);
    }

    // Whether the operation contains blocks or leaves one.
    private structured(id: OperationId): boolean { return is<Control>(this.source.code.body.rows.operations.at(id).operation); }

    private operation(this: mut<Writer>, id: OperationId): void {
        if (!this.structured(id)) {
            this.simple(id);
            return;
        }
        this.take(id);
        this.control(id);
    }

    // Whether the operation uses a value that it takes more than once.
    private reuses(operation: Operation): boolean {
        if (is<Transfer>(operation)) return reusesObject(this.source, operation);
        if (is<Build>(operation)) return reusesValue(this.source, operation);
        return is<Call>(operation) && reusesInput(operation);
    }

    private simple(this: mut<Writer>, id: OperationId): void {
        const row = this.source.code.body.rows.operations.at(id);
        const operation = row.operation;
        if (this.reuses(operation)) this.frame.flush();
        this.take(id);
        if (is<Transfer>(operation)) transfer(this.frame, this.source, this.homes, id, operation);
        else if (is<Compute>(operation)) compute(this.frame, this.source, this.homes, id, operation);
        else if (is<Build>(operation)) build(this.frame, this.source, this.homes, id, operation);
        else if (is<Call>(operation)) call(this.frame, this.source, this.homes, id, operation);
        else throw new Error("Expected an operation without blocks");
    }

    private control(this: mut<Writer>, id: OperationId): void {
        const operation = this.source.code.body.rows.operations.at(id).operation;
        if (is<Scope>(operation)) this.scope(operation);
        else if (is<Choose>(operation)) this.choose(operation);
        else if (is<Loop>(operation)) this.loop(operation);
        else if (is<Protect>(operation)) this.protect(operation);
        else if (is<Leave>(operation)) this.leave(operation);
        else throw new Error("Tasks and sequences are not written yet");
    }

    private scope(this: mut<Writer>, scope: Scope): void {
        const exits = this.source.code.facts.scopes.at(scope.mark);
        for (let position: uint32 = 0; position < exits.count; position += 1) {
            const exit = this.source.code.facts.exits.at(this.source.code.facts.pool.at<ScopeExit>(exits, position));
            if (needed(this.source.code, this.source.layout.releasing, exit.releases)) throw new Error("Releases are not written yet");
        }
        this.block(scope.body);
    }

    private part(this: mut<Writer>, block: Block): Part {
        this.frame.enter();
        this.block(block);
        let values = new IdList<Expression>();
        while (this.frame.pending() !== 0) values.append(this.frame.pop());
        values.reverse();
        const statements = this.frame.leave();
        return new Part(move(statements), move(values));
    }

    private choose(this: mut<Writer>, choose: Choose): void {
        const test = operand(this.frame, this.source, choose.test);
        const yes = this.part(choose.yes);
        const no = this.part(choose.no);
        const count = yes.values.count();
        if (count !== no.values.count()) throw new Error("Only one side of a branch has a value");
        if (count === 0) {
            branch(this.frame, test, yes.statements, no.statements);
            return;
        }
        if (yes.statements.count() === 0 && no.statements.count() === 0) {
            const again = count === 1 ? test : this.frame.keep(test, null);
            for (let position: uint32 = 0; position < count; position += 1) {
                const value = choice(this.frame.link.tree, again, yes.values.at(position), no.values.at(position));
                this.frame.push(value);
            }
            return;
        }
        this.join(test, move(yes), move(no));
    }

    // The value of a branch with statements gets a variable.
    private join(this: mut<Writer>, test: ExpressionId, yes: owned<Part>, no: owned<Part>): void {
        let results = new IdList<Expression>();
        for (let position: uint32 = 0; position < yes.values.count(); position += 1) {
            const binding = this.frame.link.tree.bindings.add(new Binding(null));
            this.frame.statement(new Variable(binding, null));
            const target = reference(this.frame.link.tree, binding);
            yes.statements.append(this.store(target, yes.values.at(position)));
            no.statements.append(this.store(target, no.values.at(position)));
            this.frame.settle(binding);
            results.append(target);
        }
        branch(this.frame, test, yes.statements, no.statements);
        for (let position: uint32 = 0; position < results.count(); position += 1) this.frame.push(results.at(position));
    }

    private store(this: mut<Writer>, target: ExpressionId, value: ExpressionId): Id<Statement> {
        const row = this.frame.link.tree.expressions.add(new Assign(target, value));
        return this.frame.link.tree.addStatement(new Evaluate(row));
    }

    private statements(this: mut<Writer>, block: Block): IdList<Statement> {
        this.frame.enter();
        this.block(block);
        return this.frame.leave();
    }

    private loop(this: mut<Writer>, loop: Loop): void {
        this.loops.enter(loop.mark);
        const step = this.statements(loop.step);
        const value = stepValue(this.frame.link.tree, step);
        const separate = value === null && step.count() !== 0;
        const inner: Id<Label> | null = separate ? this.loops.separate(this.frame.link.tree, loop.mark) : null;
        const whole = this.statements(loop.body);
        const test = headTest(this.frame.link.tree, whole);
        const body = test === null ? move(whole) : afterTest(whole);
        this.loops.leave();
        const label = this.loops.label(loop.mark);
        if (inner === null) {
            repeat(this.frame, label, test, value, body);
            return;
        }
        const both = separated(this.frame.link.tree, inner, body, step);
        repeat(this.frame, label, test, null, both);
    }

    private protect(this: mut<Writer>, protect: Protect): void {
        const inside = this.statements(protect.body);
        const body = this.frame.link.tree.block(inside);
        const handler = protect.handler;
        const finalizer = protect.finalizer;
        let binding: Id<Binding> | null = null;
        let handled = new IdList<Statement>();
        if (handler !== null) {
            const error = this.frame.link.tree.bindings.add(new Binding(this.source.slot(handler.error).name));
            binding = error;
            if (!this.homes.written(handler.error)) this.frame.settle(error);
            this.frame.enter();
            const value = reference(this.frame.link.tree, error);
            hold(this.frame, this.source, handler.error, value);
            this.block(handler.body);
            handled = this.frame.leave();
        }
        const last = finalizer === null ? new IdList<Statement>() : this.statements(finalizer.body);
        const end = this.frame.link.tree.block(last);
        if (handler === null) {
            this.frame.statement(new Guarded(body, new Finalized(end)));
            return;
        }
        const caught = this.frame.link.tree.block(handled);
        this.frame.statement(new Guarded(body, new Caught(binding, caught, finalizer === null ? null : end)));
    }

    private leave(this: mut<Writer>, leave: Leave): void {
        const exit = leave.exit;
        if (is<ReturnExit>(exit)) this.leaveBody();
        else if (is<BreakExit>(exit)) {
            const row = this.loops.leaving(this.frame.link.tree, exit.loop);
            this.frame.statement(row);
        } else if (is<ContinueExit>(exit)) {
            const row = this.loops.next(this.frame.link.tree, exit.loop);
            this.frame.statement(row);
        } else {
            const error = taken(this.frame, this.source, exit.error);
            this.frame.statement(new Raise(error));
        }
    }

    private leaveBody(this: mut<Writer>): void {
        const result = this.source.code.body.result;
        if (result === null) {
            this.frame.statement(new Return(null));
            return;
        }
        const direct = this.homes.returned(result);
        const out = this.out;
        let key: ExpressionId | null = null;
        if (out !== null) key = direct ? this.frame.pop() : this.frame.storage.key(result);
        let value = direct ? this.frame.pop() : this.frame.storage.home(result);
        if (out !== null && key !== null) {
            // The base is computed before the key.
            value = this.frame.keep(value, null);
            const array = reference(this.frame.link.tree, out);
            const zero = integer(this.frame.link.tree, 0);
            const target = this.frame.link.tree.expressions.add(new Element(array, zero));
            assign(this.frame, target, key);
        }
        this.frame.statement(new Return(value));
    }
}

// The parameters and the statements of a function that is neither a task nor a sequence.
export function writeBody(frame: mut<Frame>, source: Source): Routine {
    let writer = new Writer(frame, source);
    const inputs = writer.parameters();
    writer.block(source.code.body.root);
    const body = writer.frame.finish();
    const parameters = writer.frame.link.tree.bindings.run(inputs);
    return new Routine(parameters, body);
}
