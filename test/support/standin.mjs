import assert from "node:assert/strict";

const kinds = ["text", "number", "truth", "list", "function", "object", "null"];
const values = { stateText: "string", stateNumber: "number", stateTruth: "boolean" };

// Stands in for the functions of the frontend that take descriptions. It records each call and refuses what breaks a rule
// of part 11 that a target can break. It does not read the text of a declaration.
export class StandIn {
    calls = [];
    modules = new Map();
    // By id: { name, text, owner, facts } of a declaration, and { name, owner, count, inputs, reason } of an omission.
    declared = new Map();
    omitted = new Map();
    #module = null;

    constructor() {
        const own = Object.getOwnPropertyNames(StandIn.prototype).filter(name => !["constructor", "finish"].includes(name));
        this.api = Object.fromEntries([...own, ...Object.keys(values)].map(name => [name, (project, ...inputs) => {
            this.calls.push([name, ...inputs]);
            if (name in values) this.#value(name, ...inputs); else this[name](...inputs);
        }]));
    }

    #fresh(id) { assert.ok(!this.declared.has(id) && !this.omitted.has(id), "an id is used twice: " + id); }
    #declare(id, name, text, owner) {
        this.#fresh(id);
        this.declared.set(id, { name, text, owner, facts: [] });
    }
    #state(id, ...fact) {
        assert.ok(this.declared.has(id), "a fact for an id that is not declared: " + id);
        const { facts } = this.declared.get(id), place = JSON.stringify(fact.slice(0, 4));
        assert.ok(!facts.some(row => JSON.stringify(row.slice(0, 4)) === place), "a fact is stated twice: " + place);
        facts.push(fact);
    }
    #input(id, position) {
        const row = this.omitted.get(id);
        assert.ok(row !== undefined && row.count !== null && position < row.count, "an input that the omission does not have: " + id);
        return row.inputs[position] ??= { type: null, kinds: [], values: [] };
    }

    describeModule(instance, module, native, content) {
        const key = JSON.stringify([instance, module]);
        assert.ok(!this.modules.has(key) && native && content, "a module is described twice: " + key);
        this.#module = { names: new Set(), refers: [], passes: [], shown: native };
        this.modules.set(key, this.#module);
    }
    declareItem(id, name, native, text) {
        assert.ok(native && text.startsWith("export declare ") && !text.startsWith("export declare class "), text);
        this.#declare(id, name, text, null);
        this.#module.names.add(name);
        this.last = null;
    }
    declareType(id, name, native, text) {
        assert.ok(native && text.startsWith("export declare class ") && !text.includes("{"), text);
        this.#declare(id, name, text, null);
        this.#module.names.add(name);
        this.last = id;
    }
    declareMember(id, native, text) {
        assert.ok(this.last !== null && native, "a member without a class: " + text);
        this.#declare(id, native, text, this.last);
    }
    referTo(name, id) {
        assert.ok(!this.#module.refers.some(row => row.name === name), "a name is used twice: " + name);
        this.#module.refers.push({ name, id });
    }
    passOn(name, id) { this.#module.passes.push({ name, id }); }
    omitItem(id, owner, name, count, reason) {
        this.#fresh(id);
        assert.ok(owner === null || this.declared.has(owner), "an omission of a class that is not declared: " + name);
        assert.ok(reason);
        this.omitted.set(id, { owner, name, count, inputs: [], reason });
    }
    omittedInput(id, position, type) {
        const input = this.#input(id, position);
        assert.ok(input.type === null && input.kinds.length === 0, "an input has two rows: " + type);
        input.type = type;
    }
    omittedKind(id, position, kind) {
        const input = this.#input(id, position);
        assert.ok(kinds.includes(kind) && input.type === null && !input.kinds.includes(kind), "a kind that does not fit: " + kind);
        input.kinds.push(kind);
    }
    #value(name, id, position, value) {
        assert.equal(typeof value, values[name]);
        if (this.omitted.has(id)) {
            const input = this.#input(id, position);
            assert.ok(input.type !== null, "a value without a type");
            input.values.push(value);
        } else this.#state(id, name, position, value);
    }
    stateFact(id, subject, position, fact, value) { this.#state(id, fact, subject, position, null, value); }
    stateRequires(id, subject, position, condition, text) { this.#state(id, "requires", subject, position, null, condition, text); }
    stateThread(id, place, position) { this.#state(id, "thread", "whole", 0, null, place, position); }
    stateCalls(id, subject, position, ...flags) {
        assert.ok(flags.length === 5 && flags.every(flag => typeof flag === "boolean"));
        this.#state(id, "calls", subject, position, null, ...flags);
    }
    stateContains(id, ...rest) { this.#state(id, "contains", ...rest); }

    // What can be tested only when every module is there.
    finish() {
        for (const { refers, passes, names } of this.modules.values()) {
            for (const { name, id } of [...refers, ...passes]) assert.ok(this.declared.has(id), "a name for an id that is not declared: " + name);
            for (const { name } of [...refers, ...passes]) assert.ok(!names.has(name), "a name is declared twice: " + name);
        }
        for (const [id, { text, facts }] of this.declared) {
            if (!text.includes("(") || text.startsWith("export declare class ") || /^[\w$]+: /.test(text)) continue;
            for (const fact of ["requires", "thread"]) assert.ok(facts.some(row => row[0] === fact), id + " does not state " + fact + ": " + text);
        }
    }
}
