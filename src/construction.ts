import type { CheckedType, CheckedUse } from "@tsonic/host";
import { Error, type mut, type uint32 } from "./platform/core.js";
import { appendRow, createList, item, rowCount, type List } from "./platform/rows.js";
import { concat, decimal, indent, join, join3, join4, join5, join6, quote } from "./text.js";

class Field {
    readonly ready: string;
    readonly action: string | null;

    constructor(ready: string, action: string | null) {
        this.ready = ready;
        this.action = action;
    }
}

export class Construction {
    private readonly receiver: string;
    private readonly whole: string;
    private readonly order: string;
    private readonly errorName: string;
    private fields: List<Field>;
    private count: uint32;
    private last: uint32;

    constructor(prefix: string, receiver: string, whole: string) {
        this.receiver = receiver;
        this.whole = whole;
        this.order = concat(prefix, "installed");
        this.errorName = concat(prefix, "error");
        this.fields = createList<Field>();
        this.count = 0;
        this.last = 0;
    }

    add(this: mut<Construction>, name: string, release: string | null): void {
        const key = quote(name);
        const access = join4(this.receiver, "[", key, "]");
        const ready = join6("Object.hasOwn(", this.receiver, ", ", key, ") && ", concat(access, " !== void 0"));
        const action = release === null ? null : join4(release, "(", access, ");");
        if (action !== null) {
            this.count += 1;
            this.last = rowCount(this.fields);
        }
        appendRow(this.fields, new Field(ready, action));
    }

    record(layout: CheckedType, place: CheckedUse): string {
        if (this.count <= 1) return "";
        const ref = place.declaration();
        for (let i: uint32 = 0; i < rowCount(this.fields); i += 1) {
            if (!ref.same(layout.fieldAt(i))) continue;
            return item(this.fields, i).action === null ? "" : join5(", ", this.order, ".push(", decimal(i), ")");
        }
        throw new Error("Field outside selected constructor");
    }

    protect(body: string, setup: mut<List<string>>): string {
        const release = join4(this.whole, "(", this.receiver, ");");
        let ready = createList<string>();
        const size = rowCount(this.fields);
        for (let i: uint32 = 0; i < size; i += 1) appendRow(ready, item(this.fields, i).ready);
        const guard = size === 0 ? release : join4("if (", join(ready, " && "), ") ", release);
        let lines = createList<string>();
        appendRow(lines, join5("    try ", indent(body), " catch (", this.errorName, ") {"));
        appendRow(lines, concat("        ", guard));
        if (this.count === 1 && size > 1) {
            const field = item(this.fields, this.last);
            const action = field.action;
            if (action === null) throw new Error("Missing constructor cleanup");
            appendRow(lines, join4("        else if (", field.ready, ") ", action));
        } else if (this.count > 1) {
            appendRow(setup, join3("const ", this.order, " = [];"));
            appendRow(lines, join3("        else while (", this.order, ".length) {"));
            appendRow(lines, join3("            switch (", this.order, ".pop()) {"));
            for (let i: uint32 = 0; i < size; i += 1) {
                const action = item(this.fields, i).action;
                if (action !== null) appendRow(lines, join5("                case ", decimal(i), ": ", action, " break;"));
            }
            appendRow(lines, "            }");
            appendRow(lines, "        }");
        }
        appendRow(lines, join3("        throw ", this.errorName, ";"));
        appendRow(lines, "    }");
        return join3("{\n", join(lines, "\n"), "\n}");
    }
}
