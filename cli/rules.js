// How the functions and classes without a body in a Tsonic source behave: `<name>.rules.json` beside it, and its calls. `api` has the
// functions of the frontend, of any generation.
const record = value => typeof value === "object" && value !== null && !Array.isArray(value);
const truth = value => typeof value === "boolean";
const oneOf = (...choices) => value => choices.includes(value);
const listOf = test => value => Array.isArray(value) && value.every(test);
const only = (value, name) => record(value) && Object.keys(value).length === 1 && Object.hasOwn(value, name);

const requires = value => value === "nothing" || value === "minimum" || (only(value, "text") && typeof value.text === "string");
const thread = value => value === "any" || value === "program" || (only(value, "input") && Number.isInteger(value.input) && value.input >= 0 && value.input <= 0xffffffff);
const effects = oneOf("none", "contents", "replace"), times = ["during", "later", "repeated", "foreign", "overlapping"];
const stated = { string: "stateText", number: "stateNumber", boolean: "stateTruth" };

const inputFields = {
    keeps: truth, escapes: oneOf("no", "result"), accepts: oneOf("no", "native", "passes"),
    writes: value => listOf(effects)(value) && value.length === 2,
    calls: value => listOf(oneOf(...times))(value) && new Set(value).size === value.length,
    requires, values: listOf(value => Object.hasOwn(stated, typeof value)),
};
// An input of a function that the operation gives.
const placeFields = { accepts: inputFields.accepts, calls: inputFields.calls };
const part = value => Array.isArray(value) && value.every(word => typeof word === "string") && (value[0] === "nothing" ? value.length === 1
    : value[0] === "parameter" ? value.length === 2 : value[0] === "loan" && value.length === 3 && ["read", "mut"].includes(value[2]));
const wholeFields = {
    fails: truth, ends: truth, reenters: truth, thread, requires, inputs: Array.isArray, result: Array.isArray, receiver: record,
    category: oneOf("value", "owner", "handle", "view"), identity: truth, sendable: truth, shareable: truth, contains: listOf(part),
};

function test(value, fields, where) {
    if (!record(value)) throw new Error("Expected an object for " + where);
    for (const [name, content] of Object.entries(value)) {
        if (!Object.hasOwn(fields, name)) throw new Error("Unknown field " + name + " of " + where);
        if (!fields[name](content)) throw new Error("Wrong value of " + name + " of " + where);
    }
}

// The rules in the text of a file. `path` is for messages.
export function rulesOf(text, path) {
    const rules = JSON.parse(text);
    if (!record(rules)) throw new Error("Expected an object in " + path);
    for (const [name, row] of Object.entries(rules)) {
        const where = name + " in " + path;
        test(row, wholeFields, where);
        if (row.receiver !== undefined) test(row.receiver, inputFields, "receiver of " + where);
        for (const [position, input] of (row.inputs ?? []).entries()) test(input, inputFields, "input " + position + " of " + where);
        for (const [position, place] of (row.result ?? []).entries()) test(place, placeFields, "place " + position + " of the result of " + where);
    }
    return rules;
}

export const idOf = (instance, module, name) => instance + "/" + module + "#" + name;
// The class and the name in the id of a member that was made here, or null for a function.
export function memberOf(id) {
    const found = /#(\w+)\.(\w+)(?:\([^#]*)?$/.exec(id);
    return found === null ? null : { owner: found[1], name: found[2] };
}

function condition(api, project, id, subject, position, value) {
    const text = typeof value === "string" ? null : value.text;
    api.stateRequires(project, id, subject, position, text === null ? value : "text", text);
}

const word = value => typeof value === "boolean" ? value ? "yes" : "no" : value;

// `subject` is "input", "result", or "receiver" with the position 0.
function input(api, project, id, subject, position, row) {
    for (const name of ["keeps", "escapes", "accepts"]) if (row[name] !== undefined) api.stateFact(project, id, subject, position, name, word(row[name]));
    if (row.writes !== undefined) api.stateWrites(project, id, subject, position, ...row.writes);
    if (row.requires !== undefined) condition(api, project, id, subject, position, row.requires);
    if (row.calls !== undefined) api.stateCalls(project, id, subject, position, ...times.map(name => row.calls.includes(name)));
    for (const value of row.values ?? []) api[stated[typeof value]](project, id, position, value);
}

// States the rules of a module. `text` is the text of the module for which they are.
export function stateRules(api, project, { instance, module }, text, rules) {
    api.nameItems(project, instance, module, text);
    for (const name of Object.keys(rules)) api.nameItem(project, name, idOf(instance, module, name));
    for (const [name, { thread, requires, receiver, inputs = [], result = [], contains = [], ...facts }] of Object.entries(rules)) {
        const id = idOf(instance, module, name);
        for (const [fact, value] of Object.entries(facts)) api.stateFact(project, id, "whole", 0, fact, word(value));
        if (requires !== undefined) condition(api, project, id, "whole", 0, requires);
        if (thread !== undefined) api.stateThread(project, id, ...typeof thread === "string" ? [thread, 0] : ["input", thread.input]);
        for (const [part, name = null, access = null] of contains) api.stateContains(project, id, part, name, access);
        if (receiver !== undefined) input(api, project, id, "receiver", 0, receiver);
        for (const [position, row] of inputs.entries()) input(api, project, id, "input", position, row);
        for (const [position, row] of result.entries()) input(api, project, id, "result", position, row);
    }
}
