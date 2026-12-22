import { item } from "./platform/rows.js";
import type { CheckedType, CheckedUse } from "@tsonic/host";
import type { Plan, Procedure } from "./plan.js";
import { decimal, quote } from "./text.js";

export class Construction {
    private readonly plan: Plan;
    private readonly layout: CheckedType;
    private readonly receiver: string;
    private readonly whole: string;
    private readonly order: string;
    private readonly fields: (string | null)[] = [];
    private readonly ready: string[] = [];
    private readonly single: number | null;
    private readonly ordered: boolean;

    constructor(plan: Plan, proc: Procedure, receiver: string, layout: CheckedType, whole: string) {
        this.plan = plan;
        this.receiver = receiver;
        this.layout = layout;
        this.whole = whole;
        this.order = plan.prefix + "installed";
        let count = 0;
        let last = 0;
        for (let i = 0; i < layout.fieldCount(); i += 1) {
            const field = plan.declaration(layout.fieldAt(i));
            const storage = layout.fieldType(i);
            const release = storage !== null && field.fieldAccess() === "Value"
                ? proc.module.releases.symbol(plan, proc, proc.entry.functionNode(), storage) : null;
            const access = receiver + "[" + quote(field.name()) + "]";
            this.fields.push(release === null ? null : release + "(" + access + ");");
            this.ready.push("Object.hasOwn(" + receiver + ", " + quote(field.name()) + ") && " + access + " !== void 0");
            if (release !== null) {
                count += 1;
                last = i;
            }
        }
        this.single = count === 1 ? last : null;
        this.ordered = count > 1;
    }

    record(place: CheckedUse): string {
        if (!this.ordered) return "";
        const ref = place.declaration();
        for (let i = 0; i < this.fields.length; i += 1) {
            if (!ref.same(this.layout.fieldAt(i))) continue;
            return item(this.fields, i) === null ? "" : ", " + this.order + ".push(" + decimal(i) + ")";
        }
        throw new Error("Field outside selected constructor");
    }

    protect(body: string, setup: string[]): string {
        const error = this.plan.prefix + "error";
        const release = this.whole + "(" + this.receiver + ");";
        const cases: string[] = [];
        for (let i = 0; i < this.fields.length; i += 1) {
            const action = item(this.fields, i);
            if (action !== null) cases.push("                case " + decimal(i) + ": " + action + " break;");
        }
        const guard = this.ready.length === 0 ? release : "if (" + this.ready.join(" && ") + ") " + release;
        const lines = ["    try " + body.replaceAll("\n", "\n    ") + " catch (" + error + ") {", "        " + guard];
        if (this.single !== null && this.fields.length > 1) {
            lines.push("        else if (" + item(this.ready, this.single) + ") " + item(this.fields, this.single));
        } else if (this.ordered) {
            setup.push("const " + this.order + " = [];");
            lines.push("        else while (" + this.order + ".length) {", "            switch (" + this.order + ".pop()) {",
                ...cases, "            }", "        }");
        }
        lines.push("        throw " + error + ";", "    }");
        return "{\n" + lines.join("\n") + "\n}";
    }
}
