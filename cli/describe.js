import { allKinds, kindsOf } from "./support.js";

const stated = { string: "stateText", number: "stateNumber", boolean: "stateTruth" };
// The most omissions for one of the reader.
const most = 16;

// The rows for one input as alternatives: one for each type, and one for all kinds together. An unknown input is `null`.
function alternatives(rows) {
    const kinds = new Set(rows.flatMap(row => row.kinds ?? []));
    if (allKinds.every(kind => kinds.has(kind))) return [null];
    const types = rows.filter(row => row.text !== undefined).map(({ text, values }) => ({ text, values: values ?? [] }));
    if (kinds.size > 0) return [...types, { kinds: [...kinds] }];
    // No argument fits an input that has rows but no kind and no type.
    return types.length > 0 ? types : [{ text: "never", values: [] }];
}

// Everything that the rows say, as kinds alone.
const widened = rows => alternatives(rows.map(row => row.text === undefined ? row : { kinds: kindsOf(row) }));

function* choices(lists) {
    if (lists.length === 0) { yield []; return; }
    for (const rest of choices(lists.slice(0, -1))) for (const item of lists.at(-1)) yield [...rest, item];
}

function omit(api, project, { id, owner, name, inputs, reason }) {
    if (inputs === null) { api.omitItem(project, id, owner, name, null, reason); return; }
    let lists = inputs.map(alternatives);
    if (lists.reduce((size, list) => size * list.length, 1) > most) lists = inputs.map((rows, index) => lists[index].length > 1 ? widened(rows) : lists[index]);
    let number = 0;
    for (const choice of choices(lists)) {
        const own = number === 0 ? id : id + "." + number;
        number += 1;
        api.omitItem(project, own, owner, name, inputs.length, reason);
        for (const [position, known] of choice.entries()) {
            if (known === null) continue;
            if (known.kinds !== undefined) { for (const kind of known.kinds) api.omittedKind(project, own, position, kind); continue; }
            api.omittedInput(project, own, position, known.text);
            for (const value of known.values) api[stated[typeof value]](project, own, position, value);
        }
    }
}

// Gives an answer of the reader to the compiler. `api` has the functions of the frontend.
export function describeModules(api, project, modules) {
    for (const row of modules) {
        api.describeModule(project, row.instance, row.module, row.native, row.content);
        for (const item of row.items) {
            api.declareItem(project, item.id, item.name, item.native, item.text);
            for (const member of item.members ?? []) api.declareMember(project, member.id, member.native, member.text);
        }
        for (const { name, id } of row.refers) api.referTo(project, name, id);
        for (const { name, id } of row.passes) api.passOn(project, name, id);
        for (const item of row.omitted) omit(api, project, item);
        for (const [name, ...inputs] of row.facts) api[name](project, ...inputs);
    }
}
