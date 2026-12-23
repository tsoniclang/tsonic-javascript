// The most inputs that are described for `...rest`, and the most forms of one number of inputs.
const most = 8, limit = 64;

function* choices(lists) {
    if (lists.length === 0) { yield []; return; }
    for (const rest of choices(lists.slice(0, -1))) for (const item of lists.at(-1)) yield [...rest, item];
}

// Describes one signature: its inputs with their forms, and which of them can be left out.
function inputs(forms, checker, signature, at) {
    const nodes = signature.declaration?.parameters?.filter(row => row.name.getText() !== "this");
    return signature.parameters.map((symbol, index) => {
        const node = nodes?.[index], rest = node?.dotDotDotToken !== undefined, whole = checker.getTypeOfSymbolAtLocation(symbol, at);
        const type = rest && checker.isArrayType(whole) ? checker.getTypeArguments(whole)[0] : whole;
        return { name: /^[A-Za-z_$][\w$]*$/.test(symbol.name) && !symbol.name.startsWith("__") ? symbol.name : "input" + index,
            type, rest,
            optional: node?.questionToken !== undefined || node?.initializer !== undefined, ...forms.input(type) };
    });
}

// The input in place `index`. The last one repeats if it is `...rest`.
const place = (row, index) => index < row.length ? row[index] : row.at(-1)?.rest ? row.at(-1) : undefined;
const takes = (row, count) => (count <= row.length || row.at(-1)?.rest) && row.slice(count).every(item => item.optional || item.rest);

// Whether TypeScript would take this signature for the inputs: "yes", "no", or "some" of their values.
function accepts(checker, row, choice) {
    let sure = true;
    for (const [index, item] of choice.entries()) {
        const fits = item.types.filter(type => checker.isTypeAssignableTo(type, place(row, index).type));
        if (fits.length === 0) return "no";
        if (fits.length < item.types.length) sure = false;
    }
    return sure ? "yes" : "some";
}

// The calls that a program can make of a function with these signatures, and what is left out with its reason.
export function calls(forms, checker, signatures, at) {
    const rows = signatures.map(signature => inputs(forms, checker, signature, at)), made = new Map(), omitted = [];
    for (const [order, signature] of signatures.entries()) {
        const row = rows[order], leave = (reason, count) => omitted.push({ inputs: count, reason });
        if (signature.typeParameters !== undefined) { leave("a generic signature", row.length); continue; }
        const result = forms.result(checker.getReturnTypeOfSignature(signature));
        const free = row.findIndex(item => item.optional || item.rest), rest = row.at(-1)?.rest === true;
        const last = rest ? Math.max(most, row.length) : row.length;
        for (let count = free < 0 ? row.length : free; count <= last; count += 1) {
            const used = Array.from({ length: count }, (_, index) => place(row, index)), empty = used.find(item => item.forms.length === 0);
            if (empty !== undefined) { leave(empty.reason ?? "an input without a type", count); continue; }
            if (used.reduce((size, item) => size * item.forms.length, 1) > limit) { leave("too many forms", count); continue; }
            for (const choice of choices(used.map(item => item.forms))) add(choice, count);
        }
        function add(choice, count) {
            let left = choice, unsure = false;
            for (const earlier of rows.slice(0, order).filter(other => takes(other, count))) {
                left = left.map((item, index) => narrow(item, index, left, earlier));
                if (left.some(item => item.types.length === 0)) return;
                const answer = accepts(checker, earlier, left);
                if (answer === "yes") return;
                unsure ||= answer === "some";
            }
            const key = left.map(item => item.text).join(", ");
            if (made.has(key)) return;
            if (unsure) { leave("an earlier signature can take the same inputs", count); return; }
            if (result.text === null) { leave("the result is " + result.reason, count); return; }
            made.set(key, { signature: order, result,
                inputs: left.map((item, index) => ({ name: place(row, index).name + (index < row.length - (rest ? 1 : 0) ? "" : index), ...item })) });
        }
        // Takes away the values of a fixed list that an earlier signature receives, if all other inputs fit there too.
        function narrow(item, index, all, earlier) {
            if (item.values === null) return item;
            const fits = (type, at) => checker.isTypeAssignableTo(type, place(earlier, at).type);
            if (!all.every((other, at) => at === index || other.types.every(type => fits(type, at)))) return item;
            const kept = item.types.map((type, at) => [type, item.values[at]]).filter(([type]) => !fits(type, index));
            return { ...item, types: kept.map(pair => pair[0]), values: kept.map(pair => pair[1]) };
        }
    }
    return { calls: [...made.values()], omitted };
}
