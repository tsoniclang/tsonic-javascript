// Where a result comes from. The frontend asks it for a result that can hold a loan: a function, or a value of an open type.
// JavaScript holds its values itself, so nothing that a program has lent is needed later. Every answer is true, and the one
// that restricts a program least is taken.

// Whether a result can hold a loan. A task holds none.
const holds = ({ kind, of }) => kind === "type" || kind === "function" || (["nullable", "list"].includes(kind) && holds(of)) || (kind === "union" && of.some(part => holds(part.form)));
// The names of the inputs of a function are no part of its type.
export const withoutNames = text => text.replace(/[\w$]+\??: /g, "");
// Whether a type names one of these type parameters.
const names = (text, open) => (withoutNames(text).match(/[A-Za-z_$][\w$]*/g) ?? []).some(name => open.includes(name));
const isLent = item => !item.text.startsWith("owned<");

// A function of a library. An input that is copied when it is given is owned, and so is a receiver: then the result does not
// depend on the variable of the program. Of the others one is named, a function first, because what a library keeps holds no
// loan. The result has the texts of the inputs and of the result, the input that is its origin, and whether the receiver is
// owned.
export function given(inputs, result, open) {
    if (!holds(result.convert)) return { texts: inputs.map(item => item.text), text: result.text, origin: null, owned: false };
    const copied = item => item.copy && isLent(item), left = inputs.filter(item => !copied(item) && item.kind !== "promise");
    const origin = left.find(item => !isLent(item)) ?? left.find(item => names(item.text, open)) ?? left[0] ?? null;
    return { texts: inputs.map(item => copied(item) ? "owned<" + item.text + ">" : item.text),
        text: left.length < 2 ? result.text : "origins<" + result.text + ", " + origin.name + ">", origin, owned: true };
}

// The text of the result of a function of the program. It can come from every input.
export const returned = (inputs, result) => holds(result.convert) && inputs.length > 1
    ? "origins<" + result.text + ", " + inputs.map(item => item.name).join(" | ") + ">" : result.text;
