import type { NodeRef, TypeRef } from "@tsonic/host";
import type { Plan, Procedure } from "./plan.js";
import { decimal, quote } from "./text.js";

class Release {
    readonly ref: TypeRef;
    symbol: string | null;

    constructor(ref: TypeRef, symbol: string) {
        this.ref = ref;
        this.symbol = symbol;
    }
}

// Each module shares cleanup routines by concrete storage identity. An absent
// symbol means release has no observable runtime operation for this storage.
export class Releases {
    private readonly rows: Release[] = [];

    symbol(plan: Plan, proc: Procedure, site: NodeRef, ref: TypeRef, depth = 0): string | null {
        const known = this.rows.find(row => row.ref.same(ref));
        if (known !== undefined) return known.symbol;
        if (depth >= 256) {
            plan.refuse("JS_LIMIT", "Nested storage exceeds the release planning limit", proc, site);
            return null;
        }
        const key = "release" + decimal(this.rows.length);
        const row = new Release(ref, plan.prefix + key);
        this.rows.push(row);
        const type = plan.type(ref);
        const kind = type.kind();
        const actions: string[] = [];
        if (kind === "Nominal") {
            const hook = type.dropEntry();
            const call = hook === null ? null : plan.call(proc, hook);
            for (let i = type.fieldCount(); i > 0; i -= 1) {
                const field = plan.declaration(type.fieldAt(i - 1));
                if (field.fieldAccess() !== "Value") continue;
                const storage = type.fieldType(i - 1);
                if (storage === null) {
                    plan.refuse("JS_OPERATION", "Unresolved field storage during release", proc, site);
                    return null;
                }
                const release = this.symbol(plan, proc, site, storage, depth + 1);
                const value = "value[" + quote(field.name()) + "]";
                if (release !== null) actions.push("if (" + value + " !== void 0) " + release + "(" + value + ");");
            }
            if (actions.length === 0) {
                row.symbol = call;
                return call;
            }
            if (call !== null) actions.unshift(call + "(value);");
        } else if (kind === "FixedArray") {
            if (plan.type(type.typeArgument(1)).staticLow() !== 0) {
                const release = this.symbol(plan, proc, site, type.typeArgument(0), depth + 1);
                if (release !== null) {
                    actions.push("for (let i = value.length; i > 0; i -= 1) {");
                    actions.push("    if (value[i - 1] !== void 0) " + release + "(value[i - 1]);");
                    actions.push("}");
                }
            }
        } else if (kind === "Union") {
            const tagged = plan.unions.tagged(plan, ref);
            for (let i = 0; i < type.alternativeCount(); i += 1) {
                const arm = type.alternative(i);
                const release = this.symbol(plan, proc, site, arm, depth + 1);
                if (release === null) continue;
                const test = plan.unions.check(plan, arm, tagged, "value");
                actions.push("if (" + test + ") " + release + "(" + (tagged ? "value.value" : "value") + ");");
            }
        } else if (kind === "Callable") {
            actions.push('if (typeof value !== "function") value.release();');
        } else if (kind === "Interface") {
            actions.push("if (value.drop !== null) value.drop(value.value);");
        } else if (kind === "Shared") {
            const child = this.symbol(plan, proc, site, type.typeArgument(0), depth + 1);
            actions.push("value.owners -= 1n;", "if (value.owners !== 0n) return;");
            if (child !== null) actions.push("const payload = value.value;");
            actions.push("value.value = void 0;");
            if (child !== null) actions.push(child + "(payload);");
        } else if (kind === "Sequence") {
            actions.push("value.return();");
        } else if (kind === "Task") {
            actions.push("value.close();");
        } else if (kind === "Mutex" || kind === "Guard") {
            const action = proc.module.mutexes.operation(plan, proc, site, type.typeArgument(0),
                kind === "Guard" ? "unlock" : "dispose", "value");
            if (action) actions.push(action + ";");
        }
        if (actions.length === 0) row.symbol = null;
        else proc.module.helpers.define(key, "value", "    " + actions.join("\n    "));
        return row.symbol;
    }
}
