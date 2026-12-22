import type { MutexOperation } from "./platform/vocabulary.js";
import type { CheckedProgram, TypeRef } from "@tsonic/host";
import { arrayClass, fault, faultParameters, type Helpers, numeric } from "./numbers.js";
import type { Imports } from "./imports.js";
import type { Unions } from "./unions.js";
import type { TargetCode } from "./project.js";
import { type ImplicitlyCopyable, type mut, type uint32 } from "./platform/core.js";
import { type List, createList, appendRow, popRow, rowCount, item } from "./platform/rows.js";
import { concat, decimal, fieldKey, join, join3, join4, join5, join6, quote, slice } from "./text.js";
import { unitLength } from "./platform/characters.js";

// The payload is resident in shared memory while unlocked. A successful
// acquire transfers it to the exclusive guard. Every exit transfers it back
// before publishing the unlocked word. No other execution can see a grant.
class Storage implements ImplicitlyCopyable {
    readonly suffix: string;
    readonly size: uint32;
    readonly load: string;
    readonly store: string;

    constructor(suffix: string, size: uint32, load: string, store: string) {
        this.suffix = suffix;
        this.size = size;
        this.load = load;
        this.store = store;
    }
}

export class Mutexes {
    private layouts: List<Storage>;
    private refs: List<TypeRef>;
    code: TargetCode;
    error: string | null;

    constructor() {
        this.layouts = createList<Storage>();
        this.refs = createList<TypeRef>();
        this.code = "JS_PROVIDER";
        this.error = null;
    }

    private tooLarge(this: mut<Mutexes>): null {
        this.code = "JS_LIMIT";
        this.error = "Worker mutex payload exceeds the supported buffer size";
        return null;
    }

    private layout(this: mut<Mutexes>, program: CheckedProgram, unions: mut<Unions>, helpers: mut<Helpers>,
        ref: TypeRef, path: mut<List<TypeRef>>): Storage | null {
        for (let i: uint32 = 0; i < rowCount(this.refs); i += 1) {
            if (item(this.refs, i).same(ref)) return item(this.layouts, i);
        }
        let finite = rowCount(path) < 128;
        for (let i: uint32 = 0; i < rowCount(path); i += 1) {
            if (item(path, i).same(ref)) finite = false;
        }
        if (!finite) {
            this.error = "Worker mutex needs finite inline storage";
            return null;
        }
        const result = program.type(ref);
        const type = result.value();
        const kind = type.kind();
        const domain = numeric(kind);
        let size: uint32 = 0;
        let load = "";
        let intro = "return ";
        let stores = createList<string>();
        if (domain !== null || kind === "Boolean" || kind === "Fin") {
            let name = "Uint8";
            size = 1;
            if (domain !== null) {
                const array = arrayClass(domain);
                name = slice(array, 0, unitLength(array) - 5);
                if (domain === "UInt64" || domain === "Int64" || domain === "Float64") size = 8;
                else if (domain === "Int32" || domain === "UInt32" || domain === "Float32") size = 4;
                else if (domain === "Int16" || domain === "UInt16") size = 2;
            } else if (kind === "Fin") {
                name = "Uint32";
                size = 4;
            }
            load = join4("view.get", name, "(offset, true)", (kind === "Boolean" ? " !== 0" : ""));
            appendRow(stores, join3("view.set", name, "(offset, value, true);"));
        } else if (kind === "Absence") {
            load = "null";
        } else if (kind === "Union") {
            const count = type.alternativeCount();
            let width: uint32 = 1;
            if (count > 65536) width = 4;
            else if (count > 256) width = 2;
            const tag = concat("Uint", decimal(width * 8));
            const tagged = unions.tagged(program, ref);
            const address = concat("view, offset + ", decimal(width));
            let cases = createList<string>();
            appendRow(path, ref);
            for (let i: uint32 = 0; i < count; i += 1) {
                const arm = type.alternative(i);
                const absent = program.type(arm).value().kind() === "Absence";
                const child = absent ? null : this.layout(program, unions, helpers, arm, path);
                if (!absent && child === null) return null;
                const index = decimal(i);
                const test = unions.check(program, arm, tagged, "value");
                appendRow(stores, join3("if (", test, ") {"));
                appendRow(stores, join5("    view.set", tag, "(offset, ", index, ", true);"));
                let result = "null";
                if (child !== null) {
                    if (child.size > size) size = child.size;
                    result = join4(child.load, "(", address, ")");
                    if (tagged) result = join5("{ tag: ", unions.tag(arm), ", value: ", result, " }");
                    appendRow(stores, concat(join3("    ", child.store, "("), join4(address, ", ", (tagged ? "value.value" : "value"), ");")));
                }
                appendRow(stores, "    return;");
                appendRow(stores, "}");
                appendRow(cases, join5("    case ", index, ": return ", result, ";"));
            }
            popRow(path);
            if (size > 0xffff_fff8 - width) return this.tooLarge();
            size += width;
            appendRow(stores, 'throw new Error("InvalidMutexValue");');
            intro = join3("switch (view.get", tag, "(offset, true)) {\n    ");
            load = concat(join(cases, "\n    "), "\n    }\n    throw new Error(\"InvalidMutexTag\")");
        } else if (kind === "Nominal") {
            appendRow(path, ref);
            let fields = createList<string>();
            for (let i: uint32 = 0; i < type.fieldCount(); i += 1) {
                const declaration = program.declaration(type.fieldAt(i));
                const field = declaration.value();
                const storage = type.fieldType(i);
                if (field.fieldAccess() !== "Value" || storage === null) {
                    this.error = "Worker mutex cannot transfer a loan or an unresolved field";
                    return null;
                }
                const child = this.layout(program, unions, helpers, storage, path);
                if (child === null) return null;
                const key = join3("[", quote(field.name()), "]");
                const args = concat("view, offset + ", decimal(size));
                appendRow(fields, join6(fieldKey(field.name()), ": ", child.load, "(", args, ")"));
                appendRow(stores, join6(child.store, "(", args, ", value", key, ");"));
                if (size > 0xffff_fff8 - child.size) return this.tooLarge();
                size += child.size;
            }
            popRow(path);
            load = join3("{ ", join(fields, ", "), " }");
        } else if (kind === "FixedArray") {
            const element = type.typeArgument(0);
            const count = program.type(type.typeArgument(1)).value().staticLow();
            const scalar = numeric(program.type(element).value().kind());
            if (count === 0) load = scalar === null ? "[]" : join3("new ", arrayClass(scalar), "(0)");
            else {
                appendRow(path, ref);
                const child = this.layout(program, unions, helpers, element, path);
                if (child === null) return null;
                popRow(path);
                const length = decimal(count);
                const args = concat("view, offset + i * ", decimal(child.size));
                const initial = scalar === null ? "Array" : arrayClass(scalar);
                intro = "const values = ";
                load = concat(join5("new ", initial, "(", length, ");\n    for (let i = 0; i < "),
                join6(length, "; i += 1) values[i] = ", child.load, "(", args, ");\n    return values"));
                appendRow(stores, concat(join3("for (let i = 0; i < ", length, "; i += 1) "),
                join4(child.store, "(", args, ", value[i]);")));
                if (child.size > 0xffff_fff8 / count) return this.tooLarge();
                size = count * child.size;
            }
        } else {
            this.error = concat("Worker mutex has no transferable layout for ", kind);
            return null;
        }
        const suffix = decimal(rowCount(this.layouts));
        const read = helpers.define(concat("unpack", suffix), "view, offset", join4("    ", intro, load, ";"));
        const write = helpers.define(concat("pack", suffix), "view, offset, value", concat("    ", join(stores, "\n    ")));
        const layout = new Storage(suffix, size, read, write);
        appendRow(this.refs, ref);
        appendRow(this.layouts, layout);
        return layout;
    }

    operation(this: mut<Mutexes>, program: CheckedProgram, unions: mut<Unions>, helpers: mut<Helpers>, imports: mut<Imports>,
        worker: boolean, payload: TypeRef, role: MutexOperation, value: string, site: string): string {
        if (!worker) {
            this.error = "Synchronous mutex operations require the Node worker profile";
            return "";
        }
        let path = createList<TypeRef>();
        const layout = this.layout(program, unions, helpers, payload, path);
        if (layout === null) return "";
        if (role === "dispose") return value === "" ? "" : join4(value, "(", layout.load, "(value.data, 0))");
        const suffix = layout.suffix;
        if (role === "create") {
            const make = helpers.define(concat("mutex", suffix), "initial",
                join5("    const memory = new SharedArrayBuffer(", decimal(layout.size + 4),
                ");\n    const data = new DataView(memory, 4);\n    ", layout.store,
                "(data, 0, initial);\n    return { owner: new Int32Array(memory, 0, 1), data };"));
            return join4(make, "(", value, ")");
        }
        if (role === "unlock") {
            return concat(join5(layout.store, "(", value, ".mutex.data, 0, ", value),
                join5(".value);\n    Atomics.store(", value, ".mutex.owner, 0, 0);\n    Atomics.notify(", value,
                ".mutex.owner, 0, 1)"));
        }
        const id = imports.link("node:worker_threads", "threadId");
        const acquire = helpers.define(concat("acquire", suffix), concat("mutex", faultParameters),
            concat(join6("    const owner = ", id,
                ";\n    if (owner <= 0 || owner > 2147483647) throw new Error(\"WorkerRequired\");\n",
                "    while (true) {\n",
                "        const prior = Atomics.compareExchange(mutex.owner, 0, 0, owner);\n",
                "        if (prior === 0) break;\n"),
                join6(join3("        if (prior === owner) ", fault("LockReentry"), "\n"),
                "        Atomics.wait(mutex.owner, 0, prior);\n    }\n    try {\n",
                "        return { mutex, value: ", layout.load,
                "(mutex.data, 0) };\n    } catch (error) {\n        Atomics.store(mutex.owner, 0, 0);\n",
                "        Atomics.notify(mutex.owner, 0, 1);\n        throw error;\n    }")));
        return join6(acquire, "(", value, ", ", site, ")");
    }
}
