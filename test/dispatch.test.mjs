import assert from "node:assert/strict";
import test from "node:test";
import { qualify } from "./support/recorder.mjs";
import { compile, exercise, run, sandbox } from "./support/project.mjs";

const shapes = `
    interface Shape { area(): int32; }
    class UnitSquare implements Shape { area(): int32 { return 1; } }
    class Tile implements Shape { area(): int32 { return 4; } }
    function measure<T extends Shape>(s: T): int32 { return s.area(); }
    function read(s: Shape): int32 { return s.area(); }
    function pick(large: boolean): Shape {
        if (large) return new Tile();
        return new UnitSquare();
    }
`;

test("R465: a program with a call through an interface that no class has runs", () => {
    const output = compile({ "main.ts": `
        interface Shape { area(): int32; }
        function measure(shape: Shape | null): int32 { return shape === null ? 7 : shape.area(); }
        export function run(): int32 { return measure(null); }
    ` }, { names: ["run"] });
    exercise(output, "assert.equal(api.run(), 7);");
});

test("one interface call site accepts two verified implementations and forwards its selected slot", () => {
    const source = shapes + `
        function pickOnce(large: owned<boolean>, count: mut<int32>): Shape {
            count += 1;
            if (large) return new Tile();
            return new UnitSquare();
        }
        export function area(large: boolean): int32 { return read(pick(large)); }
        export function receiver(large: boolean): int32 {
            let count: int32 = 0;
            const value = pickOnce(large, count).area();
            return count * 10 + value;
        }
        export function forwarded(large: boolean): int32 { return measure<Shape>(pick(large)); }
        export function direct(): int32 { return measure(new Tile()) * 10 + measure(new UnitSquare()); }
        export function early(): int32 { return comptime(read(pick(true))) * 10 + comptime(read(pick(false))); }
        function exact(s: Tile | Shape): boolean { return is<Tile>(s); }
        function present(s: Shape | null): boolean { return is<Shape>(s); }
        export function arms(): boolean {
            return exact(new Tile()) && !exact(pick(true)) && present(new Tile()) && !present(null);
        }
    `;
    const names = ["area", "receiver", "forwarded", "direct", "early", "arms"];
    const output = compile({ "main.ts": source }, { names });
    exercise(output, `
        for (const flag of [true, false, false, true]) {
            const value = flag ? 4 : 1;
            assert.equal(api.area(flag), value);
            assert.equal(api.receiver(flag), 10 + value);
            assert.equal(api.forwarded(flag), value);
        }
        assert.equal(api.direct(), 41);
        assert.equal(api.early(), 41);
        assert.equal(api.arms(), true);
    `);
});

test("a mutable interface slot retains a write made before an arithmetic fault", () => {
    const source = `
        interface Counter {
            change(this: mut<this>, by: int32): int32;
            current(): int32;
        }
        class Meter implements Counter {
            n: int32;
            constructor() { this.n = 41; }
            change(this: mut<Meter>, by: int32): int32 { this.n += 1; return this.n / by; }
            current(): int32 { return this.n; }
        }
        function change(counter: mut<Counter>, by: int32): int32 { return counter.change(by); }
        export function run(by: int32): int32 {
            let counter: Counter = new Meter();
            try { return change(counter, by); } catch (error) { return counter.current(); }
        }
    `;
    exercise(compile({ "main.ts": source }, { names: ["run"] }), `
        assert.equal(api.run(2), 21);
        assert.equal(api.run(0), 42);
    `);
});

test("two bounds select both methods on the concrete receiver", () => {
    const source = `
        interface Drawable { draw(): int32; }
        interface Resizable { resize(this: mut<this>, size: int32): void; }
        class Panel implements Drawable, Resizable {
            size: int32;
            constructor() { this.size = 0; }
            draw(): int32 { return this.size; }
            resize(this: mut<Panel>, size: int32): void { this.size = size; }
        }
        function show<T extends Drawable & Resizable>(item: mut<T>): int32 {
            item.resize(4);
            return item.draw();
        }
        export function run(): int32 { let panel = new Panel(); return show(panel); }
    `;
    exercise(compile({ "main.ts": source }, { names: ["run"] }), "assert.equal(api.run(), 4);");
});

test("an owned interface value invokes the actual supplier's drop exactly once", () => {
    const files = {
        "events.ts": "export declare function tile(): void;\nexport declare function unit(): void;\n",
        "main.ts": `
            import { tile, unit } from "./events.js";
            interface Shape { area(): int32; }
            class Tile implements Shape {
                area(): int32 { return 4; }
                @drop release(this: mut<Tile>): void { tile(); }
            }
            class Unit implements Shape {
                area(): int32 { return 1; }
                @drop release(this: mut<Unit>): void { unit(); }
            }
            function finish(s: owned<Shape>): void { s.area(); }
            export function main(): void { finish(new Tile()); finish(new Unit()); }
        `,
    };
    const cwd = sandbox(files);
    const evidence = qualify(cwd, `
        export function tile() { console.log("tile"); }
        export function unit() { console.log("unit"); }
    `, false);
    const source = "events.ts";
    const text = files[source];
    const revision = "drops-1";
    const bindings = ["tile", "unit"].map(symbol => ({
        source, start: text.indexOf("export declare function " + symbol), revision,
        specifier: "../events.mjs", symbol, convention: "Values", evidence,
    }));
    const operations = bindings.map(({ start }) => ({
        start, parameters: [], failure: "Never", affinity: "Independent", reentrant: false, obligation: null,
    }));
    compile(files, { cwd, bindings, contracts: [{ source, text, revision, operations }] });
    assert.equal(run(cwd, ["out/start.mjs"]).stdout, "tile\nunit\n");
});
