import { test } from "node:test";
import { traced } from "./support/trace.mjs";

// A value goes from each union into each other one that has an arm of it. The first two arms look the same, so a union
// with both of them has a tag. A test excludes the arms that the result does not have.
const arms = [
    { type: "A", value: "new A(3)", code: "v.n" },
    { type: "B", value: "new B(4)", code: "v.m" },
    { type: "string", value: '"text"', code: "5" },
    { type: "int32", value: "6", code: "v" },
    { type: "null", value: "null", code: "7" },
];
const codes = [3, 4, 5, 6, 7];
const absence = arms.length - 1;
const unions = Array.from({ length: 1 << arms.length }, (_, set) => arms.flatMap((_, arm) => set >> arm & 1 ? [arm] : [])).filter(own => own.length > 1);
const typed = own => own.map(arm => arms[arm].type).join(" | ");
const condition = (own, value) => {
    const rest = own.filter(arm => arm !== absence).map(arm => arms[arm].type).join(" | ");
    return [own.includes(absence) ? `${value} === null` : "", rest === "" ? "" : `is<${rest}>(${value})`].filter(Boolean).join(" || ");
};
const chosen = (own, body) => own.slice(1).map(arm => `if (${condition([arm], "v")}) return ${body(arm)};`).join(" ") + ` return ${body(own[0])};`;
const made = own => own.slice(1).map(arm => `if (kind === ${arm}) return ${arms[arm].value};`).join(" ") + ` return ${arms[own[0]].value};`;

const common = 'import { type int32, type ImplicitlyCopyable, is, move } from "tsonic/core";\nimport { FixedArray } from "tsonic/collections";\n'
    + "class A implements ImplicitlyCopyable { readonly n: int32; constructor(n: int32) { this.n = n; } }\n"
    + "class B implements ImplicitlyCopyable { readonly m: int32; constructor(m: int32) { this.m = m; } }\n"
    + unions.map((own, name) => `type U${name} = ${typed(own)};
class Hold${name} { readonly held: U${name}; constructor(held: U${name}) { this.held = held; } }
function make${name}(kind: int32): U${name} { ${made(own)} }
function code${name}(v: U${name}): int32 { ${chosen(own, arm => arms[arm].code)} }`).join("\n") + "\n";

// Each way of using a narrowed value `v` as a value of the union with this number.
const uses = {
    argument: to => `return code${to}(v);`,
    local: to => `const other: U${to} = v; return code${to}(other);`,
    field: to => `const hold = new Hold${to}(v); return code${to}(hold.held);`,
    element: to => `const array = new FixedArray<U${to}, 1>(v); return code${to}(array[0]);`,
    capture: to => `const other: U${to} = v; const f = (): int32 => code${to}(other); return f();`,
    branch: to => `return code${to}(n === 9 ? make${to}(n) : v);`,
    result: null,
};

function programOf(name) {
    const lines = [], checks = [], names = [];
    unions.forEach((from, source) => unions.forEach((to, target) => {
        const both = from.filter(arm => to.includes(arm));
        if (both.length === 0) return;
        const whole = both.length === from.length;
        const inside = text => whole ? text : `if (${condition(both, "v")}) { ${text} } return 0;`;
        const own = `f${source}_${target}`;
        if (name === "result") {
            lines.push(`function r${own}(v: U${source}): U${target} { ${whole ? "return v;" : `if (${condition(both, "v")}) return v; return make${target}(0);`} }`,
                `export function ${own}(kind: int32): int32 { return code${target}(r${own}(make${source}(kind))); }`);
        } else lines.push(`export function ${own}(kind: int32): int32 { return g${own}(make${source}(kind), kind); }`,
            `function g${own}(v: U${source}, n: int32): int32 { ${inside(uses[name](target))} }`);
        names.push(own);
        for (const arm of both) checks.push([own, arm, codes[arm]]);
    }));
    return { text: common + lines.join("\n"), names, checks };
}

for (const name of Object.keys(uses)) test("each union goes into each other one: " + name, () => {
    const { text, names, checks } = programOf(name);
    traced(text, names, `for (const [name, arm, code] of ${JSON.stringify(checks)}) assert.equal(api[name](arm), code, name + " " + arm);`);
});

test("an arm that is a type parameter can be a union itself", () => {
    const own = unions.map((arms, name) => [arms, name]).filter(([arms]) => !arms.includes(1));
    const lines = own.map(([arms, name]) => {
        const whole = unions.findIndex(other => other.length === arms.length + 1 && [1, ...arms].every(arm => other.includes(arm)));
        return `export function out${name}(kind: int32): int32 { return narrow<U${name}>(make${whole}(kind), (v) => code${name}(v)); }
            export function in${name}(kind: int32): int32 { return widen<U${name}>(make${name}(kind), (v) => code${whole}(v)); }`;
    });
    const generic = `function narrow<T>(v: T | B, f: (v: T) => int32): int32 { if (is<B>(v)) return 9; return f(v); }
        function widen<T>(v: T, f: (v: T | B) => int32): int32 { return f(v); }`;
    const checks = own.flatMap(([arms, name]) => [...arms.flatMap(arm => [["out" + name, arm, codes[arm]], ["in" + name, arm, codes[arm]]]), ["out" + name, 1, 9]]);
    traced(common + generic + lines.join("\n"), own.flatMap(([, name]) => ["out" + name, "in" + name]),
        `for (const [name, arm, code] of ${JSON.stringify(checks)}) assert.equal(api[name](arm), code, name + " " + arm);`);
});

test("an owner goes from one union into the other", () => {
    traced(`
        import { type int32, is, move, type owned } from "tsonic/core";
        class A { n: int32; constructor(n: int32) { this.n = n; } @drop end(this: mut<A>): void { note(this.n); } }
        class B { m: int32; constructor(m: int32) { this.m = m; } @drop end(this: mut<B>): void { note(this.m); } }
        function make(kind: int32): A | B | null { return kind === 0 ? null : kind === 1 ? new A(1) : new B(2); }
        function one(v: owned<A | null>): int32 { return v === null ? 7 : v.n; }
        function text(v: owned<A | string>): int32 { return is<A>(v) ? v.n : 5; }
        export function narrow(kind: int32): int32 { const v = make(kind); if (is<B>(v)) return v.m; return one(move(v)); }
        export function other(kind: int32): int32 { const v = make(kind); if (v === null || is<B>(v)) return 0; return text(move(v)); }
        export function reads(kind: int32): int32 { const v = make(kind); return v === null || is<A>(v) ? seen(v) : v.m; }
        function seen(v: A | null): int32 { return v === null ? 7 : v.n; }
    `, ["narrow", "other", "reads"], `
        assert.deepEqual([0, 1, 2].map(api.narrow), [7, 1, 2]); events(1, 2);
        assert.deepEqual([0, 1, 2].map(api.other), [0, 1, 0]); events(1, 2);
        assert.deepEqual([0, 1, 2].map(api.reads), [7, 1, 2]); events(1, 2);
    `);
});
