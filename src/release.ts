import { concurrent } from "./shared.js";
import { concat, join3, join4 } from "./text.js";
import type { CheckedProgram, NodeRef, TypeRef } from "@tsonic/host";
import type { OutputModule } from "./procedure.js";
import type { Plan } from "./plan.js";
import { move, type mut, type uint32 } from "./platform/core.js";
import { appendRow, createList, editRow, item, rowCount, popRow, type List } from "./platform/rows.js";
import { decimal, join, quote } from "./text.js";

class Release {
    readonly ref: TypeRef;
    readonly key: string;
    children: List<uint32>;
    symbol: string | null;
    body: string | null;
    emitted: boolean;

    constructor(TypeRef: TypeRef, key: string, prefix: string) {
        this.ref = TypeRef;
        this.key = key;
        this.symbol = concat(prefix, key);
        this.children = createList<uint32>();
        this.body = null;
        this.emitted = false;
    }
}

export class Releases {
    rows: List<Release>;

    constructor() {
        this.rows = createList<Release>();
    }
}

function symbolAt(plan: Plan, proc: uint32, index: uint32): string | null {
    return item(item(plan.modules, item(plan.entries, proc).module).releases.rows, index).symbol;
}

// Resolve hooks during discovery. Only used helpers require definitions.
export function prepare(program: CheckedProgram, plan: mut<Plan>, proc: uint32, site: NodeRef, ref: TypeRef): boolean {
    const index = resolve(program, plan, proc, site, ref, 0);
    return index !== null && symbolAt(plan, proc, index) !== null;
}

export function symbol(program: CheckedProgram, plan: mut<Plan>, proc: uint32, site: NodeRef, ref: TypeRef): string | null {
    const root = resolve(program, plan, proc, site, ref, 0);
    if (root === null) return null;
    const name = symbolAt(plan, proc, root);
    if (name === null) return null;
    let module: mut<OutputModule> = plan.output(proc);
    if (item(module.releases.rows, root).emitted || item(module.releases.rows, root).body === null) return name;
    let pending = createList<uint32>();
    appendRow(pending, root);
    while (rowCount(pending) !== 0) {
        const index = popRow(pending);
        const body = item(module.releases.rows, index).body;
        if (body === null || item(module.releases.rows, index).emitted) continue;
        editRow(module.releases.rows, index).emitted = true;
        const row = item(module.releases.rows, index);
        module.helpers.define(row.key, "value", body);
        for (let i: uint32 = 0; i < rowCount(row.children); i += 1) {
            const child = item(row.children, i);
            if (!item(module.releases.rows, child).emitted) appendRow(pending, child);
        }
    }
    return name;
}

function component(program: CheckedProgram, plan: mut<Plan>, proc: uint32, site: NodeRef, ref: TypeRef,
    parent: uint32, depth: uint32): string | null {
    const child = resolve(program, plan, proc, site, ref, depth + 1);
    if (child === null) return null;
    const name = symbolAt(plan, proc, child);
    if (name !== null) appendRow(editRow(plan.output(proc).releases.rows, parent).children, child);
    return name;
}

function resolve(program: CheckedProgram, plan: mut<Plan>, proc: uint32, site: NodeRef, ref: TypeRef, depth: uint32): uint32 | null {
    const row = rowCount(item(plan.modules, item(plan.entries, proc).module).releases.rows);
    for (let i: uint32 = 0; i < row; i += 1) {
        if (item(item(plan.modules, item(plan.entries, proc).module).releases.rows, i).ref.same(ref)) return i;
    }
    if (depth >= 256) {
        plan.refuse("JS_LIMIT", "Nested storage exceeds the release planning limit", proc, site);
        return null;
    }
    const key = concat("release", decimal(row));
    const release = new Release(ref, key, plan.prefix);
    appendRow(plan.output(proc).releases.rows, move(release));
    const checked = program.type(ref);
    const type = checked.value();
    const kind = type.kind();
    let actions = createList<string>();
    let first = "";
    if (kind === "Nominal") {
        const hook = type.dropEntry();
        const call = hook === null ? null : plan.call(proc, hook);
        for (let i = type.fieldCount(); i > 0; i -= 1) {
            const declaration = program.declaration(type.fieldAt(i - 1));
            const field = declaration.value();
            if (field.fieldAccess() !== "Value") continue;
            const storage = type.fieldType(i - 1);
            if (storage === null) {
                plan.refuse("JS_OPERATION", "Unresolved field storage during release", proc, site);
                return null;
            }
            const release = component(program, plan, proc, site, storage, row, depth);
            const value = join3("value[", quote(field.name()), "]");
            if (release !== null) appendRow(actions, concat(join3("if (", value, " !== void 0) "), join4(release, "(", value, ");")));
        }
        if (rowCount(actions) === 0) {
            editRow(plan.output(proc).releases.rows, row).symbol = call;
            return row;
        }
        if (call !== null) first = concat(call, "(value);\n    ");
    } else if (kind === "FixedArray") {
        if (program.type(type.typeArgument(1)).value().staticLow() !== 0) {
            const release = component(program, plan, proc, site, type.typeArgument(0), row, depth);
            if (release !== null) {
                appendRow(actions, "for (let i = value.length; i > 0; i -= 1) {");
                appendRow(actions, join3("    if (value[i - 1] !== void 0) ", release, "(value[i - 1]);"));
                appendRow(actions, "}");
            }
        }
    } else if (kind === "Union") {
        const tagged = plan.unions.tagged(program, ref);
        for (let i: uint32 = 0; i < type.alternativeCount(); i += 1) {
            const arm = type.alternative(i);
            const release = component(program, plan, proc, site, arm, row, depth);
            if (release === null) continue;
            const test = plan.unions.check(program, arm, tagged, "value");
            appendRow(actions, concat(join3("if (", test, ") "), join4(release, "(", (tagged ? "value.value" : "value"), ");")));
        }
    } else if (kind === "Callable") {
        appendRow(actions, 'if (Object.hasOwn(value, "release")) value.release();');
    } else if (kind === "Interface") {
        appendRow(actions, "if (value.drop !== null) value.drop(value.value);");
    } else if (kind === "Shared") {
        const child = component(program, plan, proc, site, type.typeArgument(0), row, depth);
        if (concurrent(program, plan.options.worker, type.typeArgument(0))) {
            appendRow(actions, "if (Atomics.sub(value.owners, 0, 1n) !== 1n) return;");
        } else {
            appendRow(actions, "value.owners -= 1n;");
            appendRow(actions, "if (value.owners !== 0n) return;");
        }
        if (child !== null) appendRow(actions, "const payload = value.value;");
        appendRow(actions, "value.value = void 0;");
        if (child !== null) appendRow(actions, concat(child, "(payload);"));
    } else if (kind === "Sequence") {
        appendRow(actions, "value.return();");
    } else if (kind === "Task") {
        appendRow(actions, "value.close();");
    } else if (kind === "Mutex" || kind === "Guard") {
        const payload = type.typeArgument(0);
        const cleanup = kind === "Guard" ? "value" : component(program, plan, proc, site, payload, row, depth) ?? "";
        const action = plan.mutex(proc, site, payload, kind === "Guard" ? "unlock" : "dispose", cleanup);
        if (action !== "") appendRow(actions, concat(action, ";"));
    }
    if (rowCount(actions) === 0) editRow(plan.output(proc).releases.rows, row).symbol = null;
    else editRow(plan.output(proc).releases.rows, row).body = join3("    ", first, join(actions, "\n    "));
    return row;
}
