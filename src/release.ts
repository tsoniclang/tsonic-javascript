import type { NodeRef, TypeRef } from "@tsonic/host";
import type { Plan, Procedure } from "./plan.js";
import { decimal, quote } from "./text.js";

class Release {
    readonly ref: TypeRef;
    readonly key: string;
    readonly children: Release[] = [];
    symbol: string | null;
    body: string | null = null;
    emitted = false;

    constructor(ref: TypeRef, key: string, prefix: string) {
        this.ref = ref;
        this.key = key;
        this.symbol = prefix + key;
    }
}

// Each module shares cleanup routines by concrete storage identity. An absent
// symbol means release has no observable runtime operation for this storage.
export class Releases {
    private readonly rows: Release[] = [];

    // Discover selected drop entries during location planning, including those
    // in recursive storage. Only the generated call sites need definitions.
    prepare(plan: Plan, proc: Procedure, site: NodeRef, ref: TypeRef): boolean {
        const row = this.resolve(plan, proc, site, ref, 0);
        return row !== null && row.symbol !== null;
    }

    symbol(plan: Plan, proc: Procedure, site: NodeRef, ref: TypeRef): string | null {
        const root = this.resolve(plan, proc, site, ref, 0);
        if (root === null || root.symbol === null) return null;
        if (root.emitted || root.body === null) return root.symbol;
        const pending = [root];
        while (pending.length > 0) {
            const row = pending.pop();
            if (row === undefined || row.emitted || row.body === null) continue;
            row.emitted = true;
            proc.module.helpers.define(row.key, "value", row.body);
            for (const child of row.children) if (!child.emitted) pending.push(child);
        }
        return root.symbol;
    }

    private component(plan: Plan, proc: Procedure, site: NodeRef, ref: TypeRef, parent: Release, depth: number): string | null {
        const child = this.resolve(plan, proc, site, ref, depth + 1);
        if (child === null || child.symbol === null) return null;
        parent.children.push(child);
        return child.symbol;
    }

    private resolve(plan: Plan, proc: Procedure, site: NodeRef, ref: TypeRef, depth: number): Release | null {
        const known = this.rows.find(row => row.ref.same(ref));
        if (known !== undefined) return known;
        if (depth >= 256) {
            plan.refuse("JS_LIMIT", "Nested storage exceeds the release planning limit", proc, site);
            return null;
        }
        const key = "release" + decimal(this.rows.length);
        const row = new Release(ref, key, plan.prefix);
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
                const release = this.component(plan, proc, site, storage, row, depth);
                const value = "value[" + quote(field.name()) + "]";
                if (release !== null) actions.push("if (" + value + " !== void 0) " + release + "(" + value + ");");
            }
            if (actions.length === 0) {
                row.symbol = call;
                return row;
            }
            if (call !== null) actions.unshift(call + "(value);");
        } else if (kind === "FixedArray") {
            if (plan.type(type.typeArgument(1)).staticLow() !== 0) {
                const release = this.component(plan, proc, site, type.typeArgument(0), row, depth);
                if (release !== null) {
                    actions.push("for (let i = value.length; i > 0; i -= 1) {");
                    actions.push("    if (value[i - 1] !== void 0) " + release + "(value[i - 1]);");
                    actions.push("}");
                }
            }
        } else if (kind === "Union") {
            const tagged = plan.unions.tagged(plan.program, ref);
            for (let i = 0; i < type.alternativeCount(); i += 1) {
                const arm = type.alternative(i);
                const release = this.component(plan, proc, site, arm, row, depth);
                if (release === null) continue;
                const test = plan.unions.check(plan.program, arm, tagged, "value");
                actions.push("if (" + test + ") " + release + "(" + (tagged ? "value.value" : "value") + ");");
            }
        } else if (kind === "Callable") {
            actions.push('if (Object.hasOwn(value, "release")) value.release();');
        } else if (kind === "Interface") {
            actions.push("if (value.drop !== null) value.drop(value.value);");
        } else if (kind === "Shared") {
            const child = this.component(plan, proc, site, type.typeArgument(0), row, depth);
            actions.push("value.owners -= 1n;", "if (value.owners !== 0n) return;");
            if (child !== null) actions.push("const payload = value.value;");
            actions.push("value.value = void 0;");
            if (child !== null) actions.push(child + "(payload);");
        } else if (kind === "Sequence") {
            actions.push("value.return();");
        } else if (kind === "Task") {
            actions.push("value.close();");
        } else if (kind === "Mutex" || kind === "Guard") {
            const payload = type.typeArgument(0);
            const action = kind === "Guard" ? proc.module.mutexes.operation(plan, proc, site, payload, "unlock", "value")
                : proc.module.mutexes.dispose(plan, proc, site, payload, this.component(plan, proc, site, payload, row, depth));
            if (action) actions.push(action + ";");
        }
        if (actions.length === 0) row.symbol = null;
        else row.body = "    " + actions.join("\n    ");
        return row;
    }
}
