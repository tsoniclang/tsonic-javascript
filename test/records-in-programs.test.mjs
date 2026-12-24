import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { compile, exercise } from "./support/project.mjs";

const people = `
    class Dog { name: string; age: int32; constructor(age: int32, name: string) { this.name = name; this.age = age; } }
    type Cat = { name: string, age: int32 };
    type Stone = { weight: int32 };
`;

test("code outside gives and gets a record as an object with its fields", () => {
    exercise(compile({ "main.ts": `${people}
        export function older(cat: Cat, years: int32): Cat { return { name: copy(cat.name), age: cat.age + years }; }
        export function all(cats: Cat[]): { count: uint32, first: Cat | null } {
            return { first: cats.count === 0 ? null : { age: cats[0].age, name: copy(cats[0].name) }, count: cats.count };
        }
        export function grow(cat: mut<Cat>): void { cat.age += 1; }
    ` }, { names: ["older", "all", "grow"] }), `
        const cat = { age: 3, name: "a" };
        assert.deepEqual(api.older({ name: "x", age: 5 }, 2), { name: "x", age: 7 });
        assert.deepEqual(api.all([cat]), { count: 1, first: { name: "a", age: 3 } });
        assert.deepEqual(api.all([]), { count: 0, first: null });
    `);
});

test("a function is refused if code outside cannot tell the members of a union apart", () => {
    const refused = (text, members) => compile({ "main.ts": people + "\n" + text }, { names: ["go"], reject: new RegExp("main\\.ts:\\d+:\\d+ JS_ENTRY Code outside cannot tell the members of " + members + " apart") });
    refused("export function go(value: Cat | Dog): int32 { return value.age; }", ".*Dog.*");
    refused("export function go(n: int32): { x: int32 } | { x: float64 } { if (n === 0) return { x: 1.5 }; return { x: n }; }", ".*x: float64.*");
    refused("export function go(n: int32): (int32 | float64)[] { return [n, 1.5]; }", "int32 \\| float64");
    refused("export function go(n: int32): { part: { all: Cat | Stone } } { return { part: { all: { weight: n } } }; }", ".*weight.*");
    refused("export function go(call: (value: Cat | Dog) => int32): int32 { return call(new Dog(1, \"a\")); }", ".*Dog.*");
});

test("members that look the same are possible inside of the program and of a class", () => {
    exercise(compile({ "main.ts": `${people}
        class Kennel { guest: Cat | Dog | Stone; constructor(guest: owned<Cat | Dog | Stone>) { this.guest = move(guest); } }
        export function open(kind: int32): Kennel {
            if (kind === 0) return new Kennel(new Dog(1, "d"));
            return kind === 1 ? new Kennel({ name: "c", age: 20 }) : new Kennel({ weight: 300 });
        }
        export function look(kennel: Kennel): string {
            if (has<{ age: int32 }>(kennel.guest)) return \`\${kennel.guest.name} \${kennel.guest.age}\`;
            return \`\${kennel.guest.weight}\`;
        }
        export function choose(kennel: Kennel): int32 {
            switch (kennel.guest) {
                case is<Dog>: return 1;
                case has<{ name: string }>: return 2;
                default: return 3;
            }
        }
    ` }, { names: ["open", "look", "choose"] }), `
        const kennels = [0, 1, 2].map(kind => api.open(kind));
        assert.deepEqual(kennels.map(kennel => api.look(kennel)), ["d 1", "c 20", "300"]);
        assert.deepEqual(kennels.map(kennel => api.choose(kennel)), [1, 2, 3]);
    `);
});

test("the names of objects of JavaScript are ordinary fields", () => {
    exercise(compile({ "main.ts": `
        type Odd = { __proto__: int32, constructor: int32, toString: int32, then: int32 };
        function twice(odd: Odd): Odd { let next = copy(odd); next.__proto__ *= 2; next.constructor += 1; return next; }
        export function go(n: int32): Odd { const odd: Odd = { constructor: 1, __proto__: n, then: 4, toString: 3 }; return twice(odd); }
        export function read(odd: Odd): int32 { return odd.__proto__ * 1000 + odd.constructor * 100 + odd.toString * 10 + odd.then; }
    ` }, { names: ["go", "read"] }), `
        const odd = api.go(4);
        assert.deepEqual(Object.entries(odd).sort(), [["__proto__", 8], ["constructor", 2], ["then", 4], ["toString", 3]]);
        assert.equal(Object.getPrototypeOf(odd), Object.prototype);
        assert.equal(api.read(odd), 8234);
    `);
});

test("a function for every type with a field has one body for each type", () => {
    const made = compile({ "main.ts": `${people}
        function label<T extends { name: string }>(value: T): string { return copy(value.name); }
        function years<T>(value: T): int32 { if (has<{ age: int32 }>(value)) return value.age; return -1; }
        export function go(n: int32): string {
            const cat: Cat = { name: "c", age: n };
            const stone: Stone = { weight: 2 };
            const dog = new Dog(n + 1, "d");
            return \`\${label(cat)}\${label(dog)} \${years(cat)} \${years(dog)} \${years(stone)}\`;
        }
    ` }, { names: ["go"] });
    exercise(made, 'assert.equal(api.go(4), "cd 4 5 -1");');
});

test("a part goes directly to its name, and a part without a name is not read", () => {
    const program = compile({ "main.ts": `
        type Point = { x: int32, y: int32, label: string };
        export function sum(points: Point[]): int32 { let all: int32 = 0; for (const { x, y } of points) all += x * y; return all; }
        export function values(numbers: int32[]): int32 {
            let map = new Map<int32, int32>();
            for (const number of numbers) map.set(number, number + 1);
            let all: int32 = 0;
            for (const { value } of map) all += value;
            return all;
        }
        export function changed(point: Point): int32 { let { x, y } = point; x += y; y = x; return x + y; }
    ` }, { names: ["sum", "values", "changed"] });
    const text = readdirSync(join(program.cwd, "out")).filter(name => /^module\d+\.mjs$/.test(name)).map(name => readFileSync(join(program.cwd, "out", name), "utf8")).join("\n");
    assert.match(text, /const x = \$\d+\.x;/);
    assert.match(text, /const value = \$\d+\.value\.value;/);
    assert.doesNotMatch(text, /\.label|\.value\.key/);
    exercise(program, `
        assert.equal(api.sum([{ x: 2, y: 3, label: "a" }, { x: 4, y: 5, label: "b" }]), 26);
        assert.equal(api.values([1, 2, 3]), 9);
        assert.equal(api.changed({ x: 1, y: 2, label: "" }), 6);
    `);
});

test("a return that replaces one with values of another type gives only its own", () => {
    exercise(compile({ "main.ts": `
        function none(b: boolean, log: mut<int32[]>): void { try { if (b) { log.add(1); throw new Error("a"); } log.add(2); return; } finally { log.add(3); return; } }
        function pick(b: boolean): string | int32 { try { if (b) return "a"; return 2; } finally { if (!b) return "c"; } }
        export function log(b: boolean): int32[] { let all: int32[] = []; none(b, all); return move(all); }
        export function shown(b: boolean): string { const value = pick(b); return is<string>(value) ? value : "number"; }
    ` }, { names: ["log", "shown"] }), `
        assert.deepEqual([api.log(true), api.log(false)], [[1, 3], [2, 3]]);
        assert.deepEqual([api.shown(true), api.shown(false)], ["a", "c"]);
    `);
});
