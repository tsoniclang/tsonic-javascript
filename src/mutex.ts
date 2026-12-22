import type { NodeRef, TypeRef } from "@tsonic/host";
import { arrayClass, numeric } from "./numbers.js";
import type { Plan, Procedure } from "./plan.js";
import { decimal, quote } from "./text.js";

// The payload is resident in shared memory while unlocked. A successful
// acquire transfers it to the exclusive guard. Every exit transfers it back
// before publishing the unlocked word. No other execution can see a grant.
class Storage {
    readonly ref: TypeRef;
    readonly size: number;
    readonly load: string;
    readonly store: string;

    constructor(ref: TypeRef, size: number, load: string, store: string) {
        this.ref = ref;
        this.size = size;
        this.load = load;
        this.store = store;
    }
}

export class Mutexes {
    private readonly layouts: Storage[] = [];

    private layout(plan: Plan, proc: Procedure, site: NodeRef, ref: TypeRef, path: TypeRef[]): Storage | null {
        const prior = this.layouts.find(row => row.ref.same(ref));
        if (prior !== undefined) return prior;
        if (path.length >= 128 || path.some(parent => ref.same(parent))) {
            plan.refuse("JS_PROVIDER", "Worker mutex needs finite inline storage", proc, site);
            return null;
        }
        const type = plan.type(ref);
        const kind = type.kind();
        const domain = numeric(kind);
        let size = 0;
        let load = "";
        let intro = "return ";
        const stores: string[] = [];
        if (domain !== null || kind === "Boolean" || kind === "Fin") {
            const name = domain === null ? (kind === "Fin" ? "Uint32" : "Uint8") : arrayClass(domain).slice(0, -5);
            size = name.endsWith("64") ? 8 : name.endsWith("32") ? 4 : name.endsWith("16") ? 2 : 1;
            load = "view.get" + name + "(offset, true)" + (kind === "Boolean" ? " !== 0" : "");
            stores.push("view.set" + name + "(offset, value, true);");
        } else if (kind === "Absence") {
            load = "null";
        } else if (kind === "Union") {
            const count = type.alternativeCount();
            const width = count <= 256 ? 1 : count <= 65536 ? 2 : 4;
            const tag = "Uint" + decimal(width * 8);
            const tagged = plan.unions.tagged(plan.program, ref);
            const address = "view, offset + " + decimal(width);
            const cases: string[] = [];
            path.push(ref);
            for (let i = 0; i < count; i += 1) {
                const arm = type.alternative(i);
                const absent = plan.type(arm).kind() === "Absence";
                const child = absent ? null : this.layout(plan, proc, site, arm, path);
                if (!absent && child === null) return null;
                const index = decimal(i);
                const test = plan.unions.check(plan.program, arm, tagged, "value");
                stores.push("if (" + test + ") {", "    view.set" + tag + "(offset, " + index + ", true);");
                let result = "null";
                if (child !== null) {
                    size = Math.max(size, child.size);
                    result = child.load + "(" + address + ")";
                    if (tagged) result = "{ tag: " + plan.unions.tag(arm) + ", value: " + result + " }";
                    stores.push("    " + child.store + "(" + address + ", " + (tagged ? "value.value" : "value") + ");");
                }
                stores.push("    return;", "}");
                cases.push("    case " + index + ": return " + result + ";");
            }
            path.pop();
            size += width;
            stores.push('throw new Error("InvalidMutexValue");');
            intro = "switch (view.get" + tag + "(offset, true)) {\n    ";
            load = cases.join("\n    ") + '\n    }\n    throw new Error("InvalidMutexTag")';
        } else if (kind === "Nominal") {
            path.push(ref);
            const fields: string[] = [];
            for (let i = 0; i < type.fieldCount(); i += 1) {
                const field = plan.declaration(type.fieldAt(i));
                const storage = type.fieldType(i);
                if (field.fieldAccess() !== "Value" || storage === null) {
                    plan.refuse("JS_PROVIDER", "Worker mutex cannot transfer a loan or an unresolved field", proc, site);
                    return null;
                }
                const child = this.layout(plan, proc, site, storage, path);
                if (child === null) return null;
                const key = "[" + quote(field.name()) + "]";
                const args = "view, offset + " + decimal(size);
                fields.push(key + ": " + child.load + "(" + args + ")");
                stores.push(child.store + "(" + args + ", value" + key + ");");
                size += child.size;
            }
            path.pop();
            load = "{ " + fields.join(", ") + " }";
        } else if (kind === "FixedArray") {
            const element = type.typeArgument(0);
            const count = plan.type(type.typeArgument(1)).staticLow();
            const scalar = numeric(plan.type(element).kind());
            if (count === 0) load = scalar === null ? "[]" : "new " + arrayClass(scalar) + "(0)";
            else {
                path.push(ref);
                const child = this.layout(plan, proc, site, element, path);
                if (child === null) return null;
                path.pop();
                const length = decimal(count);
                const args = "view, offset + i * " + decimal(child.size);
                const initial = scalar === null ? "Array" : arrayClass(scalar);
                intro = "const values = ";
                load = "new " + initial + "(" + length + ");\n    for (let i = 0; i < " + length
                    + "; i += 1) values[i] = " + child.load + "(" + args + ");\n    return values";
                stores.push("for (let i = 0; i < " + length + "; i += 1) " + child.store + "(" + args + ", value[i]);");
                size = count * child.size;
            }
        } else {
            plan.refuse("JS_PROVIDER", "Worker mutex has no transferable layout for " + kind, proc, site);
            return null;
        }
        if (!Number.isSafeInteger(size) || size > 0xfffffff8) {
            plan.refuse("JS_LIMIT", "Worker mutex payload exceeds the supported buffer size", proc, site);
            return null;
        }
        const suffix = decimal(this.layouts.length);
        const helpers = proc.module.helpers;
        const read = helpers.define("unpack" + suffix, "view, offset", "    " + intro + load + ";");
        const write = helpers.define("pack" + suffix, "view, offset, value", "    " + stores.join("\n    "));
        const layout = new Storage(ref, size, read, write);
        this.layouts.push(layout);
        return layout;
    }

    private storage(plan: Plan, proc: Procedure, site: NodeRef, payload: TypeRef): Storage | null {
        if (!plan.options.worker) {
            plan.refuse("JS_PROVIDER", "Synchronous mutex operations require the Node worker profile", proc, site);
            return null;
        }
        return this.layout(plan, proc, site, payload, []);
    }

    dispose(plan: Plan, proc: Procedure, site: NodeRef, payload: TypeRef, release: string | null): string {
        const layout = this.storage(plan, proc, site, payload);
        return layout === null || release === null ? "" : release + "(" + layout.load + "(value.data, 0))";
    }

    operation(plan: Plan, proc: Procedure, site: NodeRef, payload: TypeRef,
        role: "create" | "acquire" | "unlock", value: string): string {
        const layout = this.storage(plan, proc, site, payload);
        if (layout === null) return "";
        const helpers = proc.module.helpers;
        const suffix = decimal(this.layouts.indexOf(layout));
        if (role === "create") {
            const make = helpers.define("mutex" + suffix, "initial",
                "    const memory = new SharedArrayBuffer(" + decimal(layout.size + 4) + ");\n"
                + "    const data = new DataView(memory, 4);\n"
                + "    " + layout.store + "(data, 0, initial);\n"
                + "    return { owner: new Int32Array(memory, 0, 1), data };");
            return make + "(" + value + ")";
        }
        if (role === "unlock") {
            return layout.store + "(" + value + ".mutex.data, 0, " + value + ".value);\n"
                + "    Atomics.store(" + value + ".mutex.owner, 0, 0);\n"
                + "    Atomics.notify(" + value + ".mutex.owner, 0, 1)";
        }
        const id = proc.module.link("node:worker_threads", "threadId", plan.prefix);
        const acquire = helpers.define("acquire" + suffix, "mutex",
            "    const owner = " + id + ";\n"
            + "    if (owner <= 0 || owner > 2147483647) throw new Error(\"WorkerRequired\");\n"
            + "    while (true) {\n"
            + "        const prior = Atomics.compareExchange(mutex.owner, 0, 0, owner);\n"
            + "        if (prior === 0) break;\n"
            + "        if (prior === owner) throw new Error(\"LockReentry\");\n"
            + "        Atomics.wait(mutex.owner, 0, prior);\n"
            + "    }\n"
            + "    try {\n"
            + "        return { mutex, value: " + layout.load + "(mutex.data, 0) };\n"
            + "    } catch (error) {\n"
            + "        Atomics.store(mutex.owner, 0, 0);\n"
            + "        Atomics.notify(mutex.owner, 0, 1);\n"
            + "        throw error;\n"
            + "    }");
        return acquire + "(" + value + ")";
    }
}
