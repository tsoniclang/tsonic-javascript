import { compileClient } from "@tsonic/host/build";
import { formats } from "../../scripts/target-sources.mjs";

let client;

// Compiles the client once for a test process.
export async function load() { return client ??= await compileClient("test/program/client.ts", { contracts: [formats()] }); }

const mode = { read: 0, change: 1, value: 2 };

// One function while it is written. A place is [slot, ...steps], a step is made by `field`, `element`, `arm` or `target`.
class Code {
    constructor(program) { this.program = program; this.draft = client.createDraft(); this.types = []; this.steps = new Map(); this.known = new Map(); this.lists = new Map(); }

    slot(kind, type, content) {
        const position = client[kind](this.draft, type, mode[content]);
        this.types[position] = type;
        return position;
    }
    input(type, content = "value") { return this.slot("input", type, content); }
    captured(type, content = "value") { return this.slot("captureSlot", type, content); }
    local(type, content = "value") { return this.slot("local", type, content); }
    temporary(type, content = "value") { return this.slot("temporary", type, content); }
    output(type, content = "value") { return this.slot("output", type, content); }

    place([root, ...steps]) {
        let type = this.types[root];
        for (const [kind, first, next] of steps) {
            type = next ?? first;
            if (kind === "field") client.fieldStep(this.draft, first, next);
            else if (kind === "element") client.elementStep(this.draft, first, next);
            else if (kind === "arm") client.armStep(this.draft, first);
            else client.targetStep(this.draft, first);
        }
        return client.place(this.draft, root, type);
    }

    move(result, place) { client.moves(this.draft, result, this.place(place)); return result; }
    copy(result, place) { client.copies(this.draft, result, this.place(place)); return result; }
    lend(result, place, content = "change") { client.lends(this.draft, result, this.place(place), mode[content]); return result; }
    write(place, from) { client.writes(this.draft, this.place(place), from); }
    begin(result) { client.begins(this.draft, result, this.types[result]); return result; }
    complete(object) { client.completes(this.draft, object); }
    identity(result, left, right) { client.identity(this.draft, result, this.place(left), this.place(right)); }
    // A new loan for change of a place, in a temporary.
    loan(place, type) { return this.lend(this.temporary(type, "change"), place); }

    // An operand is a place, or a number as a constant.
    reads(...operands) {
        for (const operand of operands) {
            if (typeof operand === "number") client.readsConstant(this.draft, client.wholeNumber(this.program.builder, operand >>> 0));
            else client.readsPlace(this.draft, this.place(operand));
        }
    }
    compute(result, name, left, right) { this.reads(left, right); client.computes(this.draft, result, name); return result; }
    compare(result, name, left, right) { this.reads(left, right); client.compares(this.draft, result, name); return result; }
    negate(result, operand) { this.reads(operand); client.negates(this.draft, result); return result; }
    testArm(result, place, type) { client.testsArm(this.draft, result, this.place(place), type); return result; }

    inside(write) { client.opens(this.draft); write(); client.ends(this.draft); }
    // The operand of the test is read after the blocks are written, because the client gathers it last.
    choose(test, yes, no = () => {}) { this.inside(yes); this.inside(no); this.reads(test); client.chooses(this.draft); }
    loop(body, step = () => {}) {
        const mark = client.loop(this.draft);
        this.inside(() => body(mark));
        this.inside(() => step(mark));
        client.repeats(this.draft, mark);
    }
    leave(result, from) { this.write([result], from); return this.end(); }
    end() { client.returns(this.draft); return this.last(); }
    break(mark) { client.breaks(this.draft, mark); return this.last(); }
    continue(mark) { client.continues(this.draft, mark); return this.last(); }

    // The number of the operation that was written last.
    last() { return client.lastOperation(this.draft); }
    scope(body) {
        const mark = client.scope(this.draft);
        this.inside(() => body(mark));
        client.scoped(this.draft, mark);
        return mark;
    }
    protect(body, handler, finalizer) {
        const error = handler ? client.errorSlot(this.draft, this.program.text) : -1, pending = finalizer ? client.errorSlot(this.draft, this.program.text) : -1;
        this.inside(body);
        if (handler) this.inside(() => handler(error));
        if (finalizer) this.inside(finalizer);
        client.protects(this.draft, error + 1, pending + 1);
        return this.last();
    }
    raise(error) { client.raises(this.draft, error); return this.last(); }

    // What verify finds out. A release is { place, type, flag, arm } or { flag, first, second }; an edge is [operation, way].
    // Equal releases and equal lists have the same number.
    release(step) {
        const list = step.first ? [step.first, step.second].map(steps => this.list(steps)) : [this.places(step.place), step.type, (step.flag ?? -1) + 1, (step.arm ?? -1) + 1];
        const key = (step.first ? "either " + step.flag + " " : "") + list;
        if (!this.steps.has(key)) this.steps.set(key, step.first ? client.either(this.draft, step.flag, ...list) : client.release(this.draft, ...list));
        return this.steps.get(key);
    }
    places(place) {
        const key = JSON.stringify(place);
        if (!this.known.has(key)) this.known.set(key, this.place(place));
        return this.known.get(key);
    }
    list(steps) {
        const all = steps.map(step => this.release(step)), key = String(all);
        if (!this.lists.has(key)) { for (const step of all) client.step(this.draft, step); this.lists.set(key, client.steps(this.draft)); }
        return this.lists.get(key);
    }
    // `exits` has a list of [operation, way, steps] for each scope.
    facts({ exits = [], flags = [], previous = new Map(), open = new Set() }) {
        for (const [mark, list] of exits.entries()) {
            for (const [operation, way, steps] of list) client.exit(this.draft, mark, operation, way, this.list(steps));
            client.exits(this.draft);
        }
        for (const { set, clear } of flags) {
            for (const edge of set) client.edge(this.draft, ...edge);
            client.flagSet(this.draft);
            for (const edge of clear) client.edge(this.draft, ...edge);
            client.flagClear(this.draft);
        }
        const last = this.last();
        for (let position = 0; position <= last; position += 1) {
            client.operationFacts(this.draft, previous.has(position) ? this.list(previous.get(position)) + 1 : 0, !open.has(position));
        }
    }

    take(inputs) { for (const input of inputs) client.take(this.draft, input); }
    call(target, inputs, result = -1) { this.take(inputs); client.callsInstance(this.draft, result + 1, target); }
    callValue(callee, inputs, result = -1) { this.take(inputs); client.callsValue(this.draft, result + 1, callee); }
    callMember(member, inputs, result = -1) { this.take(inputs); client.callsMember(this.draft, result + 1, member); }
    // `captures` is a list of [value, place].
    close(result, body, captures) {
        for (const [from, place] of captures) client.capture(this.draft, from, this.place(place));
        client.closes(this.draft, result, body);
    }
    show(result, delivery, from, content = "change") { client.shows(this.draft, result, delivery, from, mode[content]); }

    done(name, result = -1, type = this.program.nothing, content = "value") {
        return client.instance(this.program.builder, this.draft, name, result + 1, result < 0 ? type : this.types[result], mode[content]);
    }
    doneClosure(result = -1, content = "value") {
        return client.closure(this.program.builder, this.draft, result + 1, result < 0 ? this.program.nothing : this.types[result], mode[content]);
    }
}

export class Program {
    constructor() {
        this.builder = client.createBuilder();
        for (const name of ["int32", "int64", "uint8", "float64", "truth", "text", "absence", "nothing"]) this[name] = client[name](this.builder);
    }
    union(...arms) { for (const arm of [...arms].sort((a, b) => a - b)) client.typeItem(this.builder, arm); return client.union(this.builder); }
    array(element, length) { return client.array(this.builder, element, length); }
    shared(payload) { return client.shared(this.builder, payload); }
    task(payload) { return client.task(this.builder, payload); }
    view() { return client.view(this.builder); }
    // An input is a type, or [type, content].
    callable(inputs, result = this.nothing) {
        for (const input of inputs) { const [type, content] = [input, "value"].flat(); client.parameter(this.builder, type, mode[content]); }
        return client.callable(this.builder, result);
    }
    record(name, fields) {
        for (const [field, input] of Object.entries(fields)) {
            const [type, content] = [input, "value"].flat();
            client.field(this.builder, field, type, mode[content]);
        }
        return client.record(this.builder, name);
    }
    cleanup(type, parts = [], hook = -1) {
        for (const [position, part] of parts) client.fieldPart(this.builder, position, part);
        client.cleanup(this.builder, type, hook + 1);
    }
    delivery(concrete, seen, members) { for (const member of members) client.member(this.builder, member); return client.delivery(this.builder, concrete, seen); }
    entry(name, instance) { client.entry(this.builder, name, instance); }
    code() { return new Code(this); }
    print() { return client.print(client.program(this.builder)); }
    layout() {
        const layout = client.layout(client.program(this.builder));
        const ask = name => (...inputs) => client[name](layout, ...inputs);
        return Object.fromEntries(["tagged", "tag", "fixed", "releases", "throws", "addressed", "key", "boxed"].map(name => [name, ask(name)]));
    }
}

export const field = (position, type) => ["field", position, type];
export const element = (index, type) => ["element", index, type];
export const arm = type => ["arm", type];
export const target = type => ["target", type];
