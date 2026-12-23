import assert from "node:assert/strict";
import { test } from "node:test";
import { Program } from "./program/build.mjs";
import "./program/run.mjs";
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
