import assert from "node:assert/strict";
import { test } from "node:test";
import { arm, element, field, Program, target } from "./program/build.mjs";
import { run } from "./program/run.mjs";
import { compile, exercise } from "./support/project.mjs";

test("a union is copied where a test has excluded the members without a copy", () => {
    exercise(compile({ "main.ts": `
        class Item implements ImplicitlyCopyable { readonly id: uint32; constructor(id: uint32) { this.id = id; } }
        class Many { ids: uint32[]; constructor() { this.ids = []; } }
        class Table { rows: int32; constructor() { this.rows = 0; } }
        type Value = string | boolean | Shared<Table>;
        type Member = Value | Item | Many;
        function plain(member: Member): Value | null {
            if (is<Item>(member) || is<Many>(member)) return null;
            return copy(member);
        }
        export function go(kind: int32): string {
            let map = new Map<string, Member>();
            const table = new Shared<Table>(new Table());
            map.set("a", kind === 0 ? "x" : copy(table));
            let many = new Many();
            // A list that changes has no copy.
            many.ids.add(4);
            map.set("b", move(many));
            map.set("c", new Item(1));
            let all = "";
            for (const entry of map) {
                const value = plain(entry.value);
                all += value === null ? "none " : is<string>(value) ? value + " " : "other ";
            }
            return all;
        }
    ` }, { names: ["go"] }), 'assert.deepEqual([api.go(0), api.go(1)], ["x none none ", "other none none "]);');
});

test("a mistake of the output names the function, the type and the place", () => {
    const program = new Program(), { int32 } = program, list = program.list(int32), holder = program.record("Holder", { items: list });
    const code = program.code(), value = code.input(holder), out = code.output(holder);
    code.writeConstant([value, ["field", 0, list], ["constant", program.number(0, "uint32"), int32]], program.number(1));
    code.leave(out, code.copy(code.temporary(holder), [value]));
    program.entry("twice", code.done("twice", out));
    assert.throws(() => program.print(), /Internal error in the output of twice, for the type Holder main:3: The type has no copy/);
});

test("the copy of a member without a copy stops, and never gives the object itself", async () => {
    const program = new Program(), { int32, uint32 } = program, list = program.list(int32);
    const holder = program.uncopied(program.record("Holder", { items: list })), point = program.record("Point", { x: int32 }), either = program.union(int32, holder, point);
    const change = program.code(), given = change.input(either, "change"), index = change.local(uint32);
    change.writeConstant([index], program.number(0, "uint32"));
    change.writeConstant([given, target(either), arm(holder), field(0, list), element(index, int32)], program.number(1));
    change.writeConstant([given, target(either), arm(point), field(0, int32)], program.number(1));
    change.end();
    program.entry("change", change.done("change"));
    const code = program.code(), value = code.input(either, "read"), out = code.output(either);
    code.leave(out, code.copy(code.temporary(either), [value, target(either)]));
    program.entry("copied", code.done("copied", out, either));
    const { api, text } = await run(program), tags = [...text.matchAll(/tag === (\d+)/g)].map(([, tag]) => Number(tag));
    const results = [...new Set(tags)].map(tag => {
        const given = { tag, value: { items: [1], x: 1 } };
        try { return api.copied(given).value === given.value ? "itself" : "copy"; } catch (error) { return error.message; }
    });
    assert.deepEqual(results.sort(), ["Internal error: this member of a union has no copy", "copy"]);
});
