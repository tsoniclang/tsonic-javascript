import { nullable } from "./forms.mjs";
import { mentions } from "./generics.mjs";
import { fewest, placesOf, unfit } from "./inputs.mjs";

// The most inputs that are described for `...rest`, and the most forms of one number of inputs.
const most = 8, limit = 64;

function* choices(lists) {
    if (lists.length === 0) { yield []; return; }
    for (const rest of choices(lists.slice(0, -1))) for (const item of lists.at(-1)) yield [...rest, item];
}

// The input in place `index`. The last one repeats if it is `...rest`.
const place = (row, index) => index < row.length ? row[index] : row.at(-1)?.rest ? row.at(-1) : undefined;
const takes = (row, count) => (count <= row.length || row.at(-1)?.rest) && row.slice(count).every(item => item.optional || item.rest);

// What is passed for `null`, as a type, or nothing if the input cannot be `null`.
const absence = (checker, item) => item.absent === undefined ? [] : [item.absent === "undefined" ? checker.getUndefinedType() : checker.getNullType()];
const typesOf = (checker, item) => [...item.types, ...absence(checker, item)];

// Whether TypeScript would take this signature for the inputs: "yes", "no", or "some" of their values.
function accepts(checker, row, choice) {
    // Without the number of its places it can need more inputs.
    let sure = !row.at(-1)?.open;
    for (const [index, item] of choice.entries()) {
        const { type: target, open } = place(row, index);
        // What an open type parameter stands for decides the caller.
        if (open || mentions(checker, target, null)) { sure = false; continue; }
        const types = typesOf(checker, item), fits = types.filter(type => checker.isTypeAssignableTo(type, target));
        if (fits.length === types.length) continue;
        if (fits.length === 0 && !types.some(type => mentions(checker, type, null))) return "no";
        sure = false;
    }
    return sure ? "yes" : "some";
}

// What an input can be, for a signature that is left out.
const onlyNull = { kinds: ["null"], native: "null" };
const known = item => item.types.length === 0 ? onlyNull : { text: item.text, kind: item.kind, values: item.values };
// An input that can be `null` and has no form keeps `null` as a choice, because an earlier signature can receive it.
const withNull = row => row.empty === null || row.forms.length > 0 ? row : { ...row, forms: [{ types: [], values: null, absent: absentOf(row) }] };
const absentOf = row => row.empty === "undefined" ? "undefined" : "null";

// The inputs of a second candidate that the first one with the same types does not receive, or null if it receives all or
// refuses the others itself.
function beyond(first, inputs) {
    const own = (item, index) => item.values === null || first[index].values === null ? [] : item.values.filter(value => !first[index].values.includes(value));
    const at = inputs.findIndex((item, index) => own(item, index).length > 0);
    return at === -1 ? null : inputs.map((item, index) => [index === at ? { ...known(item), values: own(item, index) } : known(item)]);
}

// The calls that a program can make of a function with these signatures, and what is left out with its reason. The output
// calls it with an object of the type `receiver`, or without one if that is null.
export function calls(forms, signatures, at, receiver) {
    const { checker } = forms, made = new Map(), omitted = new Map();
    const rows = signatures.flatMap((signature, order) => placesOf(checker, signature).map(places => ({ signature, order, places })));
    const inner = name => ({ ...at, name: at.name + "_" + name });
    for (const [number, { signature, order, places: row }] of rows.entries()) {
        const leave = (reason, list) => omitted.set(JSON.stringify([reason, list]), { inputs: list, reason });
        const needed = fewest(row), rest = row.at(-1)?.rest === true, last = rest ? Math.max(most, row.length) : row.length;
        const object = unfit(checker, signature, receiver);
        if (row.at(-1)?.open) { leave("the number of inputs in " + row.at(-1).name + " is not known", null); continue; }
        for (let count = needed; count <= last; count += 1) {
            const used = Array.from({ length: count }, (_, index) => place(row, index));
            const generics = at.generics.ofSignature(checker, signature, used.map(item => item.type));
            const given = used.map((item, index) => {
                const row = forms.give(item.type, { ...inner(item.name), generics });
                return index < needed ? withNull(required(row)) : row.empty === "undefined" && row.others.length > 0 ? row : withNull(row);
            });
            const result = forms.take(signature.getReturnType(), { ...inner("result"), generics });
            const open = generics.open.filter(item => !at.generics.open.includes(item)).map(item => item.name);
            const all = given.map(item => [...item.forms.map(known), ...item.others]);
            if (object !== null) { leave("it needs an object of the type " + object, all); continue; }
            for (const [index, item] of given.entries()) {
                if (item.others.length > 0) leave("the input " + used[index].name + " can be " + item.others.map(other => other.native).join(" or "), all.map((list, at) => at === index ? item.others : list));
            }
            if (given.some(item => item.forms.length === 0)) continue;
            if (given.reduce((size, item) => size * item.forms.length, 1) > limit) { leave("too many forms", all); continue; }
            for (const choice of choices(given.map(item => item.forms))) add(choice, result, open);
        }
        function add(choice, result, open) {
            let left = choice, unsure = false;
            for (const other of rows.slice(0, number).filter(other => takes(other.places, choice.length))) {
                const earlier = other.places;
                left = left.map((item, index) => narrow(item, index, left, earlier));
                if (left.some(item => typesOf(checker, item).length === 0)) return;
                const answer = accepts(checker, earlier, left);
                if (answer === "yes") return;
                unsure ||= answer === "some" && other.order !== order;
            }
            const bare = left.findIndex(item => item.types.length === 0);
            if (bare !== -1) { leave("the input " + place(row, bare).name + " can be null", left.map(item => [known(item)])); return; }
            const key = left.map(item => item.text).join(", "), first = made.get(key), others = first === undefined ? left.map(item => [known(item)]) : beyond(first.inputs, left);
            if (others === null) return;
            if (result.text === null) { leave("the result is " + result.reason, others); return; }
            if (first !== undefined) { leave("another signature has the same inputs in Tsonic", others); return; }
            if (unsure) { leave("an earlier signature can take the same inputs", others); return; }
            const single = row.length - (rest ? 1 : 0), names = new Set();
            const named = index => {
                const wanted = place(row, index).name + (index < single ? "" : index);
                let name = wanted;
                for (let next = 2; names.has(name); next += 1) name = wanted + "_" + next;
                names.add(name);
                return name;
            };
            made.set(key, { signature: order, open, result, inputs: left.map((item, index) => ({ name: named(index), ...item })) });
        }
        // Takes away `null` and the values of a fixed list that an earlier signature receives, if all other inputs fit there too.
        function narrow(item, index, all, earlier) {
            if (item.values === null && item.absent === undefined) return item;
            const target = at => place(earlier, at).type, fits = (type, at) => !place(earlier, at).open && !mentions(checker, target(at), null) && checker.isTypeAssignableTo(type, target(at));
            if (!all.every((other, at) => at === index || typesOf(checker, other).every(type => fits(type, at)))) return item;
            const left = absence(checker, item).some(type => fits(type, index)) ? { ...item.whole, types: item.types, values: item.values } : item;
            if (item.values === null) return left;
            const kept = item.types.map((type, at) => [type, item.values[at]]).filter(([type]) => !fits(type, index));
            return { ...left, types: kept.map(pair => pair[0]), values: kept.map(pair => pair[1]) };
        }
    }
    return { calls: [...made.values()], omitted: [...omitted.values()] };
}

// What is known of an input that can be null and has no form to which this could be added.
export function missing(given) {
    return given.empty === null || given.forms.length > 0 ? given : { ...given, others: [...given.others, onlyNull] };
}

// An input that must be given can be empty if its type says so. If it can be left out, the call without it says that.
export function required(given) {
    if (given.empty === null || given.forms.length === 0) return given;
    const [first, ...others] = given.forms, absent = absentOf(given);
    return { ...given, forms: first.kind === "unknown" ? given.forms : [{ ...nullable(first, absent), values: first.values, absent, whole: first }, ...others] };
}
