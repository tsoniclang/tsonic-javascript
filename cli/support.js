// What the compiler can take from an answer of the reader today. When it has learned everything, this file is removed.
export const support = {
    // Classes with their members.
    members: false,
    // Functions with type parameters.
    generics: false,
    // Functions as the result of a function with inputs.
    results: false,
    // What the text of a declaration can use besides the types of the answer.
    names: ["string", "float64", "boolean", "void", "never", "null", "owned"],
};

export const allKinds = ["text", "number", "truth", "list", "function", "object"];

const kinds = { text: "text", number: "number", truth: "truth", bytes: "list", list: "list", function: "function", error: "object", promise: "object", object: "object" };

// What an input with this type can be, as kinds.
export const kindsOf = ({ text, kind }) => [...Object.hasOwn(kinds, kind) ? [kinds[kind]] : allKinds, ...(text.endsWith(" | null") ? ["null"] : [])];

// The names in a type, without those of the inputs of a function. `[]` is a list that grows.
const namesIn = text => text.replace(/[\w$]+\??: /g, "").match(/[A-Za-z_$][\w$]*|\[\]/g) ?? [];
const parametersOf = item => item.text.match(/^export declare class [\w$]+<([^>]*)>/)?.[1].split(", ") ?? [];
const without = (needs, id, owner, name, inputs) => ({ id, owner, name, inputs, reason: "not supported yet: " + needs.join(", ") });

// One module of the answer. `kept` has the ids of the classes that are declared, and `ids` gets everything that is.
function reduced(row, { members, generics, results, names }, kept, ids) {
    const refers = row.refers.filter(item => kept.has(item.id)), omitted = [];
    const known = new Set([...names, ...refers.map(item => item.name), ...row.items.filter(item => kept.has(item.id)).map(item => item.name)]);
    const missing = (texts, open) => [...new Set(texts.flatMap(namesIn))].filter(name => !known.has(name) && !open.includes(name));
    // Whether a function or a field can be declared. If not, it is omitted.
    const takes = (item, owner, outer) => {
        const { id, name, inputs, open = [] } = item;
        const texts = inputs === undefined ? [item.text.slice(item.text.indexOf(": ") + 2)] : [...inputs.map(input => input.text), item.result.text];
        const held = !results && inputs !== undefined && inputs.length > 0 && item.result.text.includes("=>");
        const needs = [...(open.length > 0 && !generics ? ["type parameters"] : []), ...(held ? ["a function as the result"] : []), ...missing(texts, [...outer, ...open])];
        if (needs.length === 0) ids.add(id);
        else omitted.push(without(needs, id, owner, name, inputs?.map(input => [input]) ?? null));
        return needs.length === 0;
    };
    const items = [];
    for (const item of row.items) {
        if (item.members === undefined) {
            if (takes(item, null, [])) items.push(item);
        } else if (members) {
            ids.add(item.id);
            items.push({ ...item, members: item.members.filter(member => takes(member, item.id, parametersOf(item))) });
        } else omitted.push(without(["classes"], item.id, null, item.name, null));
    }
    // A class that is left out covers what was left out of it. The compiler shows the last reason of a name.
    omitted.unshift(...row.omitted.filter(item => item.owner === null || kept.has(item.owner)));
    // What cannot be written in the type of an input is given by its kinds.
    const written = known => known.text === undefined || missing([known.text], []).length === 0 ? known : { kinds: kindsOf(known), native: known.text };
    const left = omitted.map(item => ({ ...item, inputs: item.inputs?.map(list => list.map(written)) ?? null }));
    const used = new Set([...items.flatMap(item => [item, ...item.members ?? []]).map(item => item.text),
        ...left.flatMap(item => (item.inputs ?? []).flat()).map(item => item.text ?? "")].flatMap(namesIn));
    return { ...row, items, omitted: left, refers: refers.filter(item => used.has(item.name)) };
}

// An answer of the reader, in which everything that the compiler cannot take is an omission with its reason.
export function supported(modules, given) {
    const ids = new Set(), kept = new Set(given.members ? modules.flatMap(row => row.items).filter(item => item.members !== undefined).map(item => item.id) : []);
    const rows = modules.map(row => reduced(row, given, kept, ids));
    return rows.map(row => ({
        ...row,
        passes: row.passes.filter(item => ids.has(item.id)),
        omitted: [...row.omitted, ...row.passes.filter(item => !ids.has(item.id))
            .map(item => without(["classes"], JSON.stringify([item.id, row.instance, row.module, item.name]), null, item.name, null))],
        facts: row.facts.filter(fact => ids.has(fact[1])),
        links: row.links.filter(link => ids.has(link.id)),
    }));
}
