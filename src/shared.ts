import type { CheckedProgram, TypeRef } from "@tsonic/host";
import { numeric } from "./numbers.js";
import { type mut, type uint32 } from "./platform/core.js";
import { createList, appendRow, item, type List, rowCount } from "./platform/rows.js";
import type { OutputModule } from "./procedure.js";
import { join3, join4, join6 } from "./text.js";

function visit(pending: mut<List<TypeRef>>, type: TypeRef): void {
    for (let i: uint32 = 0; i < rowCount(pending); i += 1) {
        if (item(pending, i).same(type)) return;
    }
    appendRow(pending, type);
}

// A structured clone may replicate immutable data. Every observable
// mutable component must keep its shared backing on the receiving agent.
export function concurrent(program: CheckedProgram, worker: boolean, payload: TypeRef): boolean {
    if (!worker) return false;
    let pending = createList<TypeRef>();
    appendRow(pending, payload);
    for (let i: uint32 = 0; i < rowCount(pending); i += 1) {
        const ref = item(pending, i);
        const read = program.type(ref);
        const type = read.value();
        const kind = type.kind();
        if (numeric(kind) !== null || kind === "Boolean" || kind === "String" || kind === "Fin" || kind === "Absence"
            || kind === "Atomic" || kind === "Mutex") continue;
        if (kind === "FixedArray" || kind === "Shared" || kind === "Weak") {
            visit(pending, type.typeArgument(0));
        } else if (kind === "Union") {
            for (let slot: uint32 = 0; slot < type.alternativeCount(); slot += 1) visit(pending, type.alternative(slot));
        } else if (kind === "Nominal") {
            if (program.declaration(type.nominalDeclaration()).value().decorator() !== null) return false;
            for (let slot: uint32 = 0; slot < type.fieldCount(); slot += 1) {
                if (program.declaration(type.fieldAt(slot)).value().fieldAccess() !== "Value") return false;
                const child = type.fieldType(slot);
                if (child === null) return false;
                visit(pending, child);
            }
        } else return false;
    }
    return true;
}

export function createShared(program: CheckedProgram, worker: boolean, output: mut<OutputModule>,
    payload: TypeRef, value: string): string {
    if (!worker) return join3("({ value: ", value, ", owners: 1n })");
    if (concurrent(program, worker, payload)) {
        const make = output.helpers.define("shared", "value",
            "    const owners = new BigUint64Array(new SharedArrayBuffer(8));\n    Atomics.store(owners, 0, 1n);\n    return { value, owners };");
        return join4(make, "(", value, ")");
    }
    const mark = output.imports.link("node:worker_threads", "markAsUncloneable");
    const local = output.helpers.define("localShared", "value",
        join3("    const handle = { value, owners: 1n };\n    ", mark, "(handle);\n    return handle;"));
    return join4(local, "(", value, ")");
}

// The compare-exchange is the only operation allowed to turn a weak
// observation into ownership. A count of zero is permanent.
export function upgradeShared(output: mut<OutputModule>, shared: boolean, handle: string): string {
    const upgrade = shared ? output.helpers.define("upgradeWorker", "handle",
        join6("    const owners = handle.owners;\n    let count = Atomics.load(owners, 0);\n",
            "    while (count !== 0n) {\n",
            "        const prior = Atomics.compareExchange(owners, 0, count, count + 1n);\n",
            "        if (prior === count) return handle;\n",
            "        count = prior;\n    }\n",
            "    return null;"))
        : output.helpers.define("upgrade", "handle",
            "    if (handle.owners === 0n) return null;\n    handle.owners += 1n;\n    return handle;");
    return join4(upgrade, "(", handle, ")");
}
