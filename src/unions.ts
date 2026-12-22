import type { TypeRef } from "@tsonic/host";
import { numeric } from "./numbers.js";
import type { Plan } from "./plan.js";
import { decimal, quote } from "./text.js";

function representation(plan: Plan, type: TypeRef): string {
    const kind = plan.type(type).kind();
    if (kind === "Absence") return "null";
    if (kind === "Int64" || kind === "UInt64") return "bigint";
    if (kind === "Fin" || numeric(kind) !== null) return "number";
    if (kind === "Boolean") return "boolean";
    if (kind === "String") return "string";
    if (kind === "Callable") return "function";
    return "object";
}

function members(plan: Plan, ref: TypeRef): TypeRef[] {
    const type = plan.type(ref);
    if (type.kind() === "Never") return [];
    if (type.kind() !== "Union") return [ref];
    const result: TypeRef[] = [];
    for (let i = 0; i < type.alternativeCount(); i += 1) result.push(type.alternative(i));
    return result;
}

export class Unions {
    private readonly tags: TypeRef[] = [];

    tag(ref: TypeRef): string {
        const known = this.tags.findIndex(type => type.same(ref));
        if (known >= 0) return decimal(known);
        this.tags.push(ref);
        return decimal(this.tags.length - 1);
    }

    tagged(plan: Plan, ref: TypeRef): boolean {
        if (plan.type(ref).kind() !== "Union") return false;
        const names = new Set<string>();
        for (const arm of members(plan, ref)) {
            const name = representation(plan, arm);
            if (names.has(name) || (name === "function" && names.has("object"))
                || (name === "object" && names.has("function"))) return true;
            names.add(name);
        }
        return false;
    }

    check(plan: Plan, arm: TypeRef, tagged: boolean, value: string): string {
        const name = representation(plan, arm);
        if (name === "null") return value + " === null";
        if (tagged) return value + " !== null && " + value + ".tag === " + this.tag(arm);
        if (name === "function") return "(" + value + " !== null && (typeof " + value
            + ' === "function" || typeof ' + value + ' === "object"))';
        const test = "typeof " + value + " === " + quote(name);
        return name === "object" ? value + " !== null && " + test : test;
    }

    partition(plan: Plan, ref: TypeRef, matched: TypeRef, remaining: TypeRef, value: string, temp: string): string {
        if (plan.type(remaining).kind() === "Never") return "(" + value + ", true)";
        if (plan.type(matched).kind() === "Never") return "(" + value + ", false)";
        const tagged = this.tagged(plan, ref);
        const tests = members(plan, matched).map(arm => this.check(plan, arm, tagged, temp));
        return "(" + temp + " = " + value + ", " + tests.join(" || ") + ")";
    }

    adapt(plan: Plan, from: TypeRef, to: TypeRef, value: string, scratch: () => string): string {
        if (from.same(to) || plan.type(from).kind() === "Absence") return value;
        const source = this.tagged(plan, from);
        const target = this.tagged(plan, to);
        if (source === target) return value;
        if (!target) {
            if (!members(plan, to).some(arm => plan.type(arm).kind() === "Absence")) return "(" + value + ").value";
            const temp = scratch();
            return "(" + temp + " = " + value + ", " + temp + " === null ? null : " + temp + ".value)";
        }
        if (plan.type(from).kind() !== "Union") return "({ tag: " + this.tag(from) + ", value: " + value + " })";
        const temp = scratch();
        const arms = members(plan, from);
        let nullable = false;
        let tag = "";
        for (const arm of arms) {
            if (plan.type(arm).kind() === "Absence") nullable = true;
            else if (!tag) tag = this.tag(arm);
            else tag = this.check(plan, arm, false, temp) + " ? " + this.tag(arm) + " : " + tag;
        }
        const carrier = "{ tag: " + tag + ", value: " + temp + " }";
        return "(" + temp + " = " + value + ", " + (nullable ? temp + " === null ? null : " : "") + carrier + ")";
    }
}
