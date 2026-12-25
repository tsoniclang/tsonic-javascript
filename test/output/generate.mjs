// Random output trees as plain objects. A seed always gives the same tree.
export function random(seed) {
    let state = seed >>> 0;
    const next = () => {
        state = state + 0x6d2b79f5 >>> 0;
        let t = Math.imul(state ^ state >>> 15, state | 1);
        t ^= t + Math.imul(t ^ t >>> 7, t | 61);
        return (t ^ t >>> 14) >>> 0;
    };
    const below = count => next() % count;
    return { next, below, pick: list => list[below(list.length)], chance: percent => below(100) < percent };
}

export const binary = ["+", "-", "*", "/", "%", "**", "&", "|", "^", "<<", ">>", ">>>", "===", "!==", "<", "<=", ">", ">=",
    "&&", "||", "??"];
const unary = ["-", "!", "~", "typeof"];
const wanted = ["a", "a", "b", "value", "a_1", "a_2", "value_1", "$1", "$2", "$l0", null, null, "await", "eval", "let", "yield",
    "arguments", "Math", "Array", "Error", "1x", "", "a-b", "λ", "𝒳", "x\u200d", "ʼn", "__proto__", "of", "undefined"];
const names = ["x", "y", "length", "class", "a b", "1", "", "λ", "__proto__", "constructor", "\"", "\n", "\u2028", "𝒳", "prototype"];
const texts = ["", "plain", "\"quoted\" 'text' `${x}`", "\\ \n \r \t \b \f \v \0", "\u2028\u2029\u007f\u0001\u001f", "𝒳 λ é", "</script>", "\x001"];

export function generate(seed) {
    const r = random(seed);
    let budget = 20 + r.below(150);
    let label = 0;
    const declare = () => ({ wanted: r.pick(wanted) });

    function expression(scope, depth) {
        budget -= 1;
        const leaf = depth > 9 || budget < 0 || r.chance(25);
        const sub = () => expression(scope, depth + 1);
        const list = most => Array.from({ length: r.below(most + 1) }, sub);
        if (leaf) switch (r.below(10)) {
            case 0: return { kind: "imul" };
            case 1: return { kind: "nothing", empty: r.chance(50) };
            case 2: return { kind: "text", value: r.pick(texts) };
            case 3: return { kind: "truth", value: r.chance(50) };
            case 4: return { kind: "integer", negative: r.chance(40), magnitude: r.pick([0, 1, 7, r.next()]) };
            case 5: return { kind: "wide", high: r.pick([0, r.next()]), low: r.next(), signed: r.chance(50) };
            case 6: return { kind: "float", high: r.pick([0, 0x7ff00000, 0xfff00000, 0x7ff80000, 0x3ff80000, 0x80000000, r.next()]),
                low: r.pick([0, r.next()]), single: r.chance(20) };
            case 7: return { kind: "this" };
            default: return scope.names.length ? { kind: "reference", binding: r.pick(scope.names) } : { kind: "nothing", empty: false };
        }
        switch (r.below(scope.star ? 16 : 15)) {
            case 0: return { kind: "member", object: sub(), name: r.pick(names) };
            case 1: return { kind: "element", object: sub(), index: sub() };
            case 2: return { kind: "invoke", callee: sub(), inputs: list(3) };
            case 3: return { kind: "create", binding: scope.names.length && r.chance(50) ? r.pick(scope.names) : null, inputs: list(3) };
            case 4: case 5: return { kind: "unary", operator: r.pick(unary), operand: sub() };
            case 6: case 7: case 8: return { kind: "binary", operator: r.pick(binary), left: sub(), right: sub() };
            case 9: return { kind: "choice", test: sub(), yes: sub(), no: sub() };
            case 10: return { kind: "assign", target: place(scope, depth + 1), value: sub() };
            case 11: return { kind: "sequence", items: [sub(), ...list(2), sub()] };
            case 12: return { kind: "array", items: list(3) };
            case 13: return { kind: "object", fields: [...new Set(Array.from({ length: r.below(4) }, () => r.pick(names)))].map(name => ({ name, value: sub() })) };
            case 14: return routine(r.chance(60) ? "arrow" : "anonymous", scope, depth + 1);
            default: return { kind: "yield", value: r.chance(70) ? sub() : null };
        }
    }

    function place(scope, depth) {
        const object = () => expression(scope, depth);
        if (scope.names.length && r.chance(50)) return { kind: "reference", binding: r.pick(scope.names) };
        return r.chance(50) ? { kind: "member", object: object(), name: r.pick(names) } : { kind: "element", object: object(), index: object() };
    }

    function routine(kind, scope, depth) {
        const star = kind !== "arrow" && r.chance(40);
        const parameters = Array.from({ length: r.below(4) }, declare);
        const inside = { names: [...scope.names, ...parameters], star, loops: [], blocks: [], loop: false };
        return { kind, star, parameters, body: block(inside, depth) };
    }

    function block(outer, depth) {
        const count = depth > 9 || budget < 0 ? r.below(2) : r.below(5);
        const declared = Array.from({ length: count }, () => r.chance(35) ? declare() : null);
        const scope = { ...outer, names: [...outer.names, ...declared.filter(Boolean)] };
        return declared.map(binding => statement(scope, depth, binding));
    }

    function statement(scope, depth, binding) {
        budget -= 1;
        const value = () => expression(scope, depth + 1);
        const inner = (change = {}) => block({ ...scope, ...change }, depth + 1);
        if (binding) return r.chance(60) ? { kind: "constant", binding, value: value() }
            : { kind: "variable", binding, value: r.chance(70) ? value() : null };
        switch (r.below(9)) {
            case 0: return { kind: "return", value: r.chance(70) ? value() : null };
            case 1: return { kind: "raise", value: value() };
            case 2: case 3: return { kind: "if", test: value(), yes: inner(), no: r.chance(50) ? inner() : null };
            case 4: {
                const own = r.chance(50) ? { label: label++ } : null;
                const body = inner({ loop: true, loops: own ? [...scope.loops, own] : scope.loops, blocks: own ? [...scope.blocks, own] : scope.blocks });
                if (r.chance(30)) return { kind: "do", label: own, body, test: value() };
                return { kind: "repeat", label: own, test: r.chance(70) ? value() : null, step: r.chance(50) ? value() : null, body };
            }
            case 5: {
                if (scope.blocks.length && r.chance(50)) return { kind: "break", label: r.pick(scope.blocks) };
                if (scope.loops.length && r.chance(50)) return { kind: "continue", label: r.pick(scope.loops) };
                if (scope.loop) return { kind: r.chance(50) ? "break" : "continue", label: null };
                return { kind: "evaluate", value: value() };
            }
            case 6: {
                const body = inner();
                if (r.chance(30)) return { kind: "protect", body, handler: null, finalizer: inner() };
                const caught = r.chance(70) ? declare() : null;
                const handler = inner(caught ? { names: [...scope.names, caught] } : {});
                return { kind: "protect", body, binding: caught, handler, finalizer: r.chance(40) ? inner() : null };
            }
            case 7: {
                const own = r.chance(60) ? { label: label++ } : null;
                return { kind: "group", label: own, body: inner({ blocks: own ? [...scope.blocks, own] : scope.blocks }) };
            }
            default: return { kind: "evaluate", value: value() };
        }
    }

    const items = [];
    const top = { names: [], star: false, loops: [], blocks: [], loop: false };
    const kinds = Array.from({ length: 1 + r.below(6) }, () => r.pick(["function", "function", "constant", "import", "start", "export", "reexport"]));
    const bindings = kinds.map(kind => ["function", "constant", "import"].includes(kind) ? declare() : null);
    top.names = bindings.filter(Boolean);
    kinds.forEach((kind, index) => {
        const binding = bindings[index];
        const exported = "out" + index + r.pick(["", " spaced", "λ"]);
        if (kind === "function") items.push({ ...routine("function", top, 1), binding });
        else if (kind === "constant") items.push({ kind: "constant", binding, value: expression(top, 1) });
        else if (kind === "import") items.push({ kind: "import", specifier: "./m" + index + ".mjs", name: r.pick(["x", "default", "two words"]), binding });
        else if (kind === "reexport") items.push({ kind: "reexport", specifier: "node:fs", name: r.pick(["x", "default"]), exported });
        else if (kind === "export" && top.names.length) items.push({ kind: "export", binding: r.pick(top.names), name: exported });
        else items.push({ kind: "start", value: expression(top, 1) });
    });
    return items;
}
