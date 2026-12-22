import { item } from "./platform/rows.js";
import type { NodeRef, TypeRef } from "@tsonic/host";
import { numeric } from "./numbers.js";
import type { Plan, Procedure } from "./plan.js";
import { decimal, quote } from "./text.js";

function scalar(plan: Plan, ref: TypeRef): boolean {
    const kind = plan.type(ref).kind();
    return numeric(kind) !== null || kind === "String" || kind === "Boolean" || kind === "Fin" || kind === "Absence";
}

// Only invoked at a checked copy site. Helpers capture no caller state and
// operate exclusively on the selected storage shape.
export class Copies {
    private readonly types: TypeRef[] = [];
    private readonly immutable: { ref: TypeRef, share: boolean }[] = [];

    private share(plan: Plan, ref: TypeRef): boolean {
        if (scalar(plan, ref)) return true;
        const prior = this.immutable.find(row => row.ref.same(ref));
        if (prior !== undefined) return prior.share;
        const share = this.inspect(plan, ref);
        this.immutable.push({ ref, share });
        return share;
    }

    private inspect(plan: Plan, ref: TypeRef): boolean {
        const pending = [ref];
        for (let position = 0; position < pending.length; position++) {
            const current = item(pending, position);
            if (scalar(plan, current)) continue;
            const type = plan.type(current);
            if (type.kind() === "Union") {
                if (position === 0 && plan.unions.tagged(plan, current)) return false;
                for (let i = 0; i < type.alternativeCount(); i++) {
                    const arm = type.alternative(i);
                    if (!pending.some(value => value.same(arm))) pending.push(arm);
                }
                continue;
            }
            if (type.kind() !== "Nominal" || type.nominalCapability() !== "ImplicitlyCopyable"
                || type.dropHook() !== null || type.requiresFinish()) return false;
            for (let i = 0; i < type.fieldCount(); i++) {
                const field = plan.declaration(type.fieldAt(i));
                if (!field.isReadonlyField()) return false;
                if (field.fieldAccess() === "Read") continue;
                const child = type.fieldType(i);
                if (field.fieldAccess() !== "Value" || child === null) return false;
                if (!pending.some(value => value.same(child))) pending.push(child);
            }
        }
        return true;
    }

    private require(plan: Plan, ref: TypeRef): string {
        let index = this.types.findIndex(known => known.same(ref));
        if (index < 0) {
            index = this.types.length;
            this.types.push(ref);
        }
        return plan.prefix + "copy" + decimal(index);
    }

    private component(plan: Plan, ref: TypeRef, source: string): string {
        if (this.share(plan, ref)) return source;
        const type = plan.type(ref);
        if (type.kind() === "FixedArray" && this.share(plan, type.typeArgument(0))) return source + ".slice()";
        return this.require(plan, ref) + "(" + source + ")";
    }

    emit(plan: Plan, proc: Procedure, site: NodeRef, ref: TypeRef, source: string): string {
        const start = this.types.length;
        const expression = this.component(plan, ref, source);
        for (let i = start; i < this.types.length && plan.diagnostic === null; i += 1) {
            const type = plan.type(item(this.types, i));
            const kind = type.kind();
            let copied: string;
            if (kind === "Weak") {
                copied = "value";
            } else if (kind === "Shared") {
                proc.module.helpers.define("copy" + decimal(i), "value", "    value.owners += 1n;\n    return value;");
                continue;
            } else if (kind === "FixedArray") {
                const element = type.typeArgument(0);
                const empty = plan.type(type.typeArgument(1)).staticLow() === 0;
                copied = empty ? "[]" : "value.map(" + this.require(plan, element) + ")";
            } else if (kind === "Nominal") {
                const fields: string[] = [];
                for (let slot = 0; slot < type.fieldCount(); slot += 1) {
                    const field = plan.declaration(type.fieldAt(slot));
                    const key = "[" + quote(field.name()) + "]";
                    const child = "value" + key;
                    const storage = type.fieldType(slot);
                    if (field.fieldAccess() === "Read") fields.push(key + ": " + child);
                    else if (field.fieldAccess() !== "Value" || storage === null) {
                        plan.refuse("JS_OPERATION", "No copy layout for " + field.name(), proc, site);
                        return "";
                    } else fields.push(key + ": " + this.component(plan, storage, child));
                }
                copied = "{ " + fields.join(", ") + " }";
            } else if (kind === "Union") {
                const tagged = plan.unions.tagged(plan, item(this.types, i));
                const source = tagged ? "value.value" : "value";
                copied = "value";
                for (let slot = 0; slot < type.alternativeCount(); slot += 1) {
                    const arm = type.alternative(slot);
                    if (plan.type(arm).kind() === "Absence" || (!tagged && scalar(plan, arm))) continue;
                    const test = plan.unions.check(plan, arm, tagged, "value");
                    const child = this.component(plan, arm, source);
                    const result = tagged ? "{ tag: " + plan.unions.tag(arm) + ", value: " + child + " }" : child;
                    copied = test + " ? " + result + " : " + copied;
                }
            } else {
                plan.refuse("JS_OPERATION", "No component copy for " + kind, proc, site);
                return "";
            }
            proc.module.helpers.define("copy" + decimal(i), "value", "    return " + copied + ";");
        }
        return expression;
    }
}
