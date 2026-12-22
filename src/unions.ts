import type { CheckedProgram, CheckedType, TypeRef } from "@tsonic/host";
import { numeric } from "./numbers.js";
import { Error, type mut, type uint32 } from "./platform/core.js";
import { appendRow, createList, item, rowCount, type List } from "./platform/rows.js";
import { createNames, findName, internName } from "./platform/names.js";
import { concat, decimal, join, join3, join4, join5, quote } from "./text.js";

export class Temporaries {
    private readonly prefix: string;
    private names: List<string>;

    constructor(prefix: string) {
        this.prefix = prefix;
        this.names = createList<string>();
    }

    next(this: mut<Temporaries>): string {
        const name = join3(this.prefix, "t", decimal(rowCount(this.names)));
        appendRow(this.names, name);
        return name;
    }

    declaration(): string {
        return rowCount(this.names) === 0 ? "" : join3("let ", join(this.names, ", "), ";");
    }
}

function representation(program: CheckedProgram, ref: TypeRef): string {
    const kind = program.type(ref).value().kind();
    if (kind === "Absence") return "null";
    if (kind === "Int64" || kind === "UInt64") return "bigint";
    if (kind === "Fin" || numeric(kind) !== null) return "number";
    if (kind === "Boolean") return "boolean";
    if (kind === "String") return "string";
    if (kind === "Callable") return "function";
    return "object";
}

function nullable(program: CheckedProgram, type: CheckedType): boolean {
    if (type.kind() !== "Union") return type.kind() === "Absence";
    for (let i: uint32 = 0; i < type.alternativeCount(); i += 1) {
        if (program.type(type.alternative(i)).value().kind() === "Absence") return true;
    }
    return false;
}

export class Unions {
    private tags: List<TypeRef>;

    constructor() {
        this.tags = createList<TypeRef>();
    }

    tag(this: mut<Unions>, ref: TypeRef): string {
        const next = rowCount(this.tags);
        for (let i: uint32 = 0; i < next; i += 1) {
            if (item(this.tags, i).same(ref)) return decimal(i);
        }
        appendRow(this.tags, ref);
        return decimal(next);
    }

    tagged(program: CheckedProgram, ref: TypeRef): boolean {
        const result = program.type(ref);
        const type = result.value();
        if (type.kind() !== "Union") return false;
        let names = createNames();
        for (let i: uint32 = 0; i < type.alternativeCount(); i += 1) {
            const name = representation(program, type.alternative(i));
            if (findName(names, name) !== null) return true;
            if (internName(names, name) === null) throw new Error("Exhausted representation names");
        }
        return false;
    }

    check(this: mut<Unions>, program: CheckedProgram, arm: TypeRef, tagged: boolean, value: string): string {
        const name = representation(program, arm);
        if (name === "null") return concat(value, " === null");
        if (tagged) return join5(value, " !== null && ", value, ".tag === ", this.tag(arm));
        const test = join4("typeof ", value, " === ", quote(name));
        return name === "object" ? join3(value, " !== null && ", test) : test;
    }

    partition(this: mut<Unions>, program: CheckedProgram, ref: TypeRef, matched: TypeRef, remaining: TypeRef,
        value: string, temp: string): string {
        if (program.type(remaining).value().kind() === "Never") return join3("(", value, ", true)");
        const result = program.type(matched);
        const type = result.value();
        if (type.kind() === "Never") return join3("(", value, ", false)");
        const tagged = this.tagged(program, ref);
        let tests = createList<string>();
        if (type.kind() === "Union") {
            for (let i: uint32 = 0; i < type.alternativeCount(); i += 1) {
                appendRow(tests, this.check(program, type.alternative(i), tagged, temp));
            }
        } else appendRow(tests, this.check(program, matched, tagged, temp));
        return concat(join3("(", temp, " = "), join4(value, ", ", join(tests, " || "), ")"));
    }

    adapt(this: mut<Unions>, program: CheckedProgram, from: TypeRef, to: TypeRef, value: string,
        scratch: mut<Temporaries>): string {
        if (from.same(to)) return value;
        const result = program.type(from);
        const type = result.value();
        if (type.kind() === "Absence") return value;
        const source = this.tagged(program, from);
        const target = this.tagged(program, to);
        if (source === target) return value;
        if (!target) {
            if (!nullable(program, program.type(to).value())) return join3("(", value, ").value");
            const temp = scratch.next();
            return concat(join4("(", temp, " = ", value), join5(", ", temp, " === null ? null : ", temp, ".value)"));
        }
        if (type.kind() !== "Union") return join5("({ tag: ", this.tag(from), ", value: ", value, " })");
        const temp = scratch.next();
        let absent = false;
        let tag = "";
        for (let i: uint32 = 0; i < type.alternativeCount(); i += 1) {
            const arm = type.alternative(i);
            if (program.type(arm).value().kind() === "Absence") absent = true;
            else if (tag === "") tag = this.tag(arm);
            else tag = join5(this.check(program, arm, false, temp), " ? ", this.tag(arm), " : ", tag);
        }
        const carrier = join5("{ tag: ", tag, ", value: ", temp, " }");
        return concat(join4("(", temp, " = ", value),
                join4(", ", (absent ? concat(temp, " === null ? null : ") : ""), carrier, ")"));
    }
}
