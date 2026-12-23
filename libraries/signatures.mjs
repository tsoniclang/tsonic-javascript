import { isName, nullable } from "./forms.mjs";
import { mentions } from "./generics.mjs";

// The most inputs that are described for `...rest`, and the most forms of one number of inputs.
const most = 8, limit = 64;

function* choices(lists) {
    if (lists.length === 0) { yield []; return; }
    for (const rest of choices(lists.slice(0, -1))) for (const item of lists.at(-1)) yield [...rest, item];
}

// The inputs of one signature, and which of them can be left out.
function inputs(checker, signature) {
    const nodes = signature.declaration?.parameters?.filter(row => row.name.getText() !== "this");
    return signature.parameters.map((symbol, index) => {
        const node = nodes?.[index], rest = node?.dotDotDotToken !== undefined, whole = checker.getTypeOfSymbol(symbol);
        return { name: isName(symbol.name) ? symbol.name : "input" + index, rest, optional: node?.questionToken !== undefined || node?.initializer !== undefined,
            type: rest && checker.isArrayType(whole) ? checker.getTypeArguments(whole)[0] : whole };
    });
}

// The input in place `index`. The last one repeats if it is `...rest`.
const place = (row, index) => index < row.length ? row[index] : row.at(-1)?.rest ? row.at(-1) : undefined;
const takes = (row, count) => (count <= row.length || row.at(-1)?.rest) && row.slice(count).every(item => item.optional || item.rest);

// Whether TypeScript would take this signature for the inputs: "yes", "no", or "some" of their values.
function accepts(checker, row, choice) {
    let sure = true;
    for (const [index, item] of choice.entries()) {
        const target = place(row, index).type;
        // What an open type parameter stands for decides the caller.
        if (mentions(checker, target, null)) { sure = false; continue; }
        const fits = item.types.filter(type => checker.isTypeAssignableTo(type, target));
        if (fits.length === item.types.length) continue;
        if (fits.length === 0 && !item.types.some(type => mentions(checker, type, null))) return "no";
        sure = false;
    }
    return sure ? "yes" : "some";
}

// What an input can be, for a signature that is left out.
const known = item => ({ text: item.text, kind: item.kind, values: item.values });

// The calls that a program can make of a function with these signatures, and what is left out with its reason.
export function calls(forms, signatures, at) {
    const { checker } = forms, rows = signatures.map(signature => inputs(checker, signature)), made = new Map(), omitted = new Map();
    const inner = name => ({ ...at, name: at.name + "_" + name });
    for (const [order, signature] of signatures.entries()) {
        const row = rows[order], leave = (reason, list) => omitted.set(JSON.stringify([reason, list]), { inputs: list, reason });
        const free = row.findIndex(item => item.optional || item.rest), rest = row.at(-1)?.rest === true;
        const last = rest ? Math.max(most, row.length) : row.length;
        for (let count = free < 0 ? row.length : free; count <= last; count += 1) {
            const used = Array.from({ length: count }, (_, index) => place(row, index));
            const generics = at.generics.ofSignature(checker, signature, used.map(item => item.type));
            const given = used.map(item => {
                const row = forms.give(item.type, { ...inner(item.name), generics });
                return item.optional || item.rest ? row.empty === "undefined" ? row : missing(row) : required(row);
            });
            const result = forms.take(signature.getReturnType(), { ...inner("result"), generics });
            const open = generics.open.filter(item => !at.generics.open.includes(item)).map(item => item.name);
            const all = given.map(item => [...item.forms.map(known), ...item.others]);
            for (const [index, item] of given.entries()) {
                if (item.others.length > 0) leave("the input " + used[index].name + " can be " + item.others.map(other => other.native).join(" or "), all.map((list, at) => at === index ? item.others : list));
            }
            if (given.some(item => item.forms.length === 0)) continue;
            if (given.reduce((size, item) => size * item.forms.length, 1) > limit) { leave("too many forms", all); continue; }
            for (const choice of choices(given.map(item => item.forms))) add(choice, result, open);
        }
        function add(choice, result, open) {
            let left = choice, unsure = false;
            for (const earlier of rows.slice(0, order).filter(other => takes(other, choice.length))) {
                left = left.map((item, index) => narrow(item, index, left, earlier));
                if (left.some(item => item.types.length === 0)) return;
                const answer = accepts(checker, earlier, left);
                if (answer === "yes") return;
                unsure ||= answer === "some";
            }
            const key = left.map(item => item.text).join(", ");
            if (made.has(key)) return;
            if (unsure) { leave("an earlier signature can take the same inputs", left.map(item => [known(item)])); return; }
            if (result.text === null) { leave("the result is " + result.reason, left.map(item => [known(item)])); return; }
            const single = row.length - (rest ? 1 : 0);
            made.set(key, { signature: order, open, result, inputs: left.map((item, index) => ({ name: place(row, index).name + (index < single ? "" : index), ...item })) });
        }
        // Takes away the values of a fixed list that an earlier signature receives, if all other inputs fit there too.
        function narrow(item, index, all, earlier) {
            if (item.values === null) return item;
            const target = at => place(earlier, at).type, fits = (type, at) => !mentions(checker, target(at), null) && checker.isTypeAssignableTo(type, target(at));
            if (!all.every((other, at) => at === index || other.types.every(type => fits(type, at)))) return item;
            const kept = item.types.map((type, at) => [type, item.values[at]]).filter(([type]) => !fits(type, index));
            return { ...item, types: kept.map(pair => pair[0]), values: kept.map(pair => pair[1]) };
        }
    }
    return { calls: [...made.values()], omitted: [...omitted.values()] };
}

// What is known of an input that can be null and has no form to which this could be added.
function missing(given) {
    if (given.empty === null || given.forms.length > 0 || given.others.length === 0) return given;
    return { ...given, others: [...given.others, { kinds: ["null"], native: "null" }] };
}

// An input that must be given can be empty if its type says so. If it can be left out, the call without it says that.
export function required(given) {
    if (given.empty === null || given.forms.length === 0) return missing(given);
    const [first, ...others] = given.forms;
    return { ...given, forms: first.kind === "unknown" ? given.forms : [{ ...nullable(first, given.empty === "undefined" ? "undefined" : "null"), values: first.values }, ...others] };
}
