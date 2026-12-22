import { compileClient } from "@tsonic/host/build";
import { formats } from "../../scripts/target-sources.mjs";

let client;

// Compiles the client once for a test process.
export async function load() { return client ??= await compileClient("test/program/client.ts", { contracts: [formats()] }); }

const mode = { read: 0, change: 1, value: 2 };

// One function while it is written. A place is [slot, ...steps], a step is made by `field`, `element`, `arm` or `target`.
class Code {
    constructor(program) { this.program = program; this.draft = client.createDraft(); this.types = []; }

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
