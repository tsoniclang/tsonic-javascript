import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, execute, exercise, text } from "./support/project.mjs";

const types = `
class P implements ImplicitlyCopyable { x: int32; y: int32; constructor(x: int32) { this.x = x; this.y = 0; } }
class Box { p: P; constructor(x: int32) { this.p = new P(x); }
    add(this: mut<Box>, p: P): void { this.p.x += p.x; this.p.y += p.x; } }
function see(p: P): int32 { return p.x; }
function two(a: P, b: P): int32 { return a.x * 100 + b.x; }
function change(b: mut<P>): int32 { b.x += 1; return b.x; }
function after(a: P, b: int32): int32 { return a.x * 100 + b; }
function both(a: P, b: mut<P>): int32 { b.x = 50; return a.x; }
function fresh(b: mut<P>): P { b = new P(b.x + 1); return b; }
function apply(f: (p: P, q: mut<P>) => int32, p: mut<P>): int32 { return f(p, p); }
async function wait(): Task<int32> { return 1; }
`;

// The bodies of the functions, the result, and how many copies the output has.
const programs = {
    read: ["let b = new Box(1); return see(b.p) + two(b.p, b.p);", 102, 0],
    loop: ["let p = new P(3); let all: int32 = 0; for (let i: int32 = 0; i < 3; i += 1) { all += see(p); p.x += 1; } return all;", 12, 0],
    chosen: ["const p = new P(3); const q = new P(4); return see(two(p, q) > 1 ? p : q);", 3, 1],
    receiver: ["let b = new Box(1); b.add(b.p); return b.p.x * 10 + b.p.y;", 21, 1],
    other: ["let p = new P(3); return both(p, p);", 3, 1],
    later: ["let p = new P(3); return after(p, change(p));", 304, 1],
    earlier: ["let p = new P(3); return two(new P(change(p)), p);", 404, 0],
    replaced: ["let p = new P(3); return after(p, fresh(p).x);", 304, 1],
    moved: ["let p = new P(3); return two(p, move(p));", 303, 0],
    value: ["let p = new P(3); return apply((a, b) => { b.x = 8; return a.x; }, p);", 3, 1],
};

// The functions that the output has for this one: a function is written from its first line to a line with one bracket.
function written(output, name) {
    const start = output.indexOf("function " + name + "(");
    return output.slice(start, output.indexOf("\n}", start));
}

test("an input that is copied has the value of its turn, and the copy is made only where something changes the place", () => {
    const names = Object.keys(programs).map(name => "go_" + name);
    const source = types + names.map((name, i) => `export function ${name}(): int32 { ${Object.values(programs)[i][0]} }`).join("\n");
    const built = compile({ "main.ts": source }, { names });
    exercise(built, Object.entries(programs).map(([name, [, result]]) => `assert.equal(api.go_${name}(), ${result}, "${name}");`).join("\n"));
    const output = text(built, built.manifest.entries[0].module), copies = name => written(output, name).split("copy(").length - 1;
    for (const [name, [, , count]] of Object.entries(programs)) if (!["moved", "value", "chosen"].includes(name)) assert.equal(copies("go_" + name), count, name);
    assert.equal(copies("apply"), 1);
    assert.equal(copies("see") + copies("two") + copies("after"), 0);
});

test("an async function has its own copy, and an arrow in `move` as well", () => {
    exercise(compile({ "main.ts": types + `
        async function long(p: P, n: int32): Task<int32> { const a = await wait(); return p.x * 10 + n + a; }
        export async function waits(): Task<int32> { let p = new P(3); const t = long(p, p.x); p.x = 9; return await move(t) * 10 + p.x; }
        export function arrow(): int32 { let p = new P(3); const f = move(() => see(p)); p.x = 9; return f() * 10 + p.x; }
        export function behind(): int32 { const p = new P(4); const f = keep(p); return f(); }
        function keep(p: P): () => int32 { return move(() => p.x + p.y); }
    ` }, { names: ["waits", "arrow", "behind"] }), `
        assert.equal((await new Promise(receive => api.waits().take(receive))).value, 349);
        assert.equal(api.arrow(), 39);
        assert.equal(api.behind(), 4);
    `);
});

// Random calls. The compiler evaluates the same functions and makes every copy.
function random(seed) {
    let state = seed * 2654435761 >>> 0;
    return count => { state = Math.imul(state ^ state >>> 15, 2246822519) + 0x9e3779b9 >>> 0; return (state >>> 8) % count; };
}

function body(next) {
    const places = ["p", "q", "b.p"], place = () => places[next(3)];
    const number = depth => {
        const form = next(depth > 2 ? 4 : 9);
        if (form === 0) return place() + ".x";
        if (form === 1) return String(next(9));
        if (form === 2) return `change(${place()})`;
        if (form === 3) return `see(${place()})`;
        if (form === 4) return `after(${value(depth + 1)}, ${number(depth + 1)})`;
        if (form === 5) return `two(${value(depth + 1)}, ${value(depth + 1)})`;
        if (form === 6) return `both(${place()}, ${place()})`;
        if (form === 7) return `three(${value(depth + 1)}, ${number(depth + 1)}, ${place()})`;
        return `(${number(depth + 1)} > 50 ? ${number(depth + 1)} : ${number(depth + 1)})`;
    };
    const value = depth => {
        const form = next(depth > 2 ? 3 : 6);
        if (form < 3) return place();
        if (form === 3) return `fresh(${place()})`;
        if (form === 4) return `new P(${number(depth + 1)})`;
        return `(${number(depth + 1)} > 9 ? ${place()} : ${place()})`;
    };
    const lines = Array.from({ length: 4 }, () => {
        const form = next(4);
        if (form === 0) return `b.add(${place()});`;
        if (form === 1) return `${place()} = ${value(0)};`;
        if (form === 2) return `for (let i: int32 = 0; i < 2; i += 1) all += ${number(0)} % 1000;`;
        return `all += ${number(0)} % 1000;`;
    });
    return `let p = new P(1); let q = new P(2); let b = new Box(3); let all: int32 = 0; ${lines.join(" ")} return all * 7 + p.x + q.x * 3 + b.p.y;`;
}

test("random calls give the same results in the compiler and in Node", () => {
    const count = Number(process.env.INPUTS_COUNT ?? 300), start = Number(process.env.INPUTS_SEED ?? 1);
    const names = Array.from({ length: count }, (_, i) => "go" + i);
    const three = "function three(a: P, n: int32, b: mut<P>): int32 { b.x = b.x % 100 + n % 100; return a.x % 1000 + n % 1000; }\n";
    const small = types.replaceAll("a.x * 100 + b", "a.x % 1000 * 10 + b");
    const functions = names.map((name, i) => `function ${name}(): int32 { ${body(random(start + i))} }`);
    const settled = names.map(name => `    if (${name}() !== comptime(${name}())) return "${name}";`);
    const source = small + three + functions.join("\n") + `\nexport function differs(): string {\n${settled.join("\n")}\n    return "";\n}`;
    const built = compile({ "main.ts": source }, { names: ["differs"] });
    assert.equal(execute(built.cwd, `import { differs } from "./out/${built.manifest.entries[0].module}";\nconsole.log("[" + differs() + "]");`).stdout, "[]\n");
});
