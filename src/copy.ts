import { concurrent } from "./shared.js";
import type { CheckedProgram, TypeRef } from "@tsonic/host";
import { numeric, type Helpers } from "./numbers.js";
import type { Unions } from "./unions.js";
import { type mut, type uint32 } from "./platform/core.js";
import { createList, appendRow, item, type List, rowCount } from "./platform/rows.js";
import { concat, decimal, fieldKey, join, join3, join4, join5, quote } from "./text.js";

function intern(rows: mut<List<TypeRef>>, ref: TypeRef): uint32 {
    const next = rowCount(rows);
    for (let i: uint32 = 0; i < next; i += 1) {
        if (item(rows, i).same(ref)) return i;
    }
    appendRow(rows, ref);
    return next;
}

export function scalar(program: CheckedProgram, ref: TypeRef): boolean {
    const kind = program.type(ref).value().kind();
    return numeric(kind) !== null || kind === "String" || kind === "Boolean" || kind === "Fin" || kind === "Absence";
}

// Only invoked at a checked copy site. Helpers capture no caller state and
// operate exclusively on the selected storage shape.
export class Copies {
    private types: List<TypeRef>;
    private examined: List<TypeRef>;
    private immutable: List<boolean>;
    private readonly prefix: string;
    error: string | null;

    constructor(prefix: string) {
        this.prefix = prefix;
        this.types = createList<TypeRef>();
        this.examined = createList<TypeRef>();
        this.immutable = createList<boolean>();
        this.error = null;
    }

    private share(this: mut<Copies>, program: CheckedProgram, unions: Unions, ref: TypeRef): boolean {
        if (scalar(program, ref)) return true;
        const index = intern(this.examined, ref);
        if (index < rowCount(this.immutable)) return item(this.immutable, index);
        const share = this.inspect(program, unions, ref);
        appendRow(this.immutable, share);
        return share;
    }

    private inspect(program: CheckedProgram, unions: Unions, ref: TypeRef): boolean {
        let pending = createList<TypeRef>();
        appendRow(pending, ref);
        for (let position: uint32 = 0; position < rowCount(pending); position += 1) {
            const current = item(pending, position);
            if (scalar(program, current)) continue;
            const read = program.type(current);
            const type = read.value();
            if (type.kind() === "Union") {
                if (position === 0 && unions.tagged(program, current)) return false;
                for (let i: uint32 = 0; i < type.alternativeCount(); i += 1) {
                    const arm = type.alternative(i);
                    intern(pending, arm);
                }
                continue;
            }
            if (type.kind() !== "Nominal" || type.nominalCapability() !== "ImplicitlyCopyable"
                || type.dropHook() !== null || type.requiresFinish()) return false;
            for (let i: uint32 = 0; i < type.fieldCount(); i += 1) {
                const declaration = program.declaration(type.fieldAt(i));
                const field = declaration.value();
                if (!field.isReadonlyField()) return false;
                if (field.fieldAccess() === "Read") continue;
                const child = type.fieldType(i);
                if (field.fieldAccess() !== "Value" || child === null) return false;
                intern(pending, child);
            }
        }
        return true;
    }

    private require(this: mut<Copies>, ref: TypeRef): string {
        const index = intern(this.types, ref);
        return join3(this.prefix, "copy", decimal(index));
    }

    private component(this: mut<Copies>, program: CheckedProgram, unions: Unions, ref: TypeRef, source: string): string {
        if (this.share(program, unions, ref)) return source;
        const read = program.type(ref);
        const type = read.value();
        if (type.kind() === "FixedArray" && this.share(program, unions, type.typeArgument(0))) return concat(source, ".slice()");
        return join4(this.require(ref), "(", source, ")");
    }

    emit(this: mut<Copies>, program: CheckedProgram, unions: mut<Unions>, helpers: mut<Helpers>, ref: TypeRef, source: string, worker: boolean): string {
        const start = rowCount(this.types);
        const expression = this.component(program, unions, ref, source);
        for (let i: uint32 = start; i < rowCount(this.types); i += 1) {
            const current = item(this.types, i);
            const read = program.type(current);
            const type = read.value();
            const kind = type.kind();
            let copied = "";
            if (kind === "Weak") {
                copied = "value";
            } else if (kind === "Shared") {
                helpers.define(concat("copy", decimal(i)), "value", concurrent(program, worker, type.typeArgument(0))
                    ? "    Atomics.add(value.owners, 0, 1n);\n    return value;" : "    value.owners += 1n;\n    return value;");
                continue;
            } else if (kind === "FixedArray") {
                const element = type.typeArgument(0);
                const empty = program.type(type.typeArgument(1)).value().staticLow() === 0;
                copied = empty ? "[]" : join3("value.map(", this.require(element), ")");
            } else if (kind === "Nominal") {
                let fields = createList<string>();
                for (let slot: uint32 = 0; slot < type.fieldCount(); slot += 1) {
                    const declaration = program.declaration(type.fieldAt(slot));
                    const field = declaration.value();
                    const key = fieldKey(field.name());
                    const child = join3("value[", quote(field.name()), "]");
                    const storage = type.fieldType(slot);
                    if (field.fieldAccess() === "Read") appendRow(fields, join3(key, ": ", child));
                    else if (field.fieldAccess() !== "Value" || storage === null) {
                        this.error = concat("No copy layout for ", field.name());
                        return "";
                    } else appendRow(fields, join3(key, ": ", this.component(program, unions, storage, child)));
                }
                copied = join3("{ ", join(fields, ", "), " }");
            } else if (kind === "Union") {
                const tagged = unions.tagged(program, item(this.types, i));
                const source = tagged ? "value.value" : "value";
                copied = "value";
                for (let slot: uint32 = 0; slot < type.alternativeCount(); slot += 1) {
                    const arm = type.alternative(slot);
                    if (program.type(arm).value().kind() === "Absence" || (!tagged && scalar(program, arm))) continue;
                    const test = unions.check(program, arm, tagged, "value");
                    const child = this.component(program, unions, arm, source);
                    const result = tagged ? join5("{ tag: ", unions.tag(arm), ", value: ", child, " }") : child;
                    copied = join5(test, " ? ", result, " : ", copied);
                }
            } else {
                this.error = concat("No component copy for ", kind);
                return "";
            }
            helpers.define(concat("copy", decimal(i)), "value", join3("    return ", copied, ";"));
        }
        return expression;
    }
}
