import { item } from "./platform/rows.js";
import type { CheckedUse, NodeRef } from "@tsonic/host";
import type { Plan, Procedure } from "./plan.js";
import { decimal } from "./text.js";

export function ungroup(plan: Plan, proc: Procedure, start: NodeRef): CheckedUse {
    let use = plan.use(proc, start);
    while (use.kind() === "Group") use = plan.use(proc, proc.node(use.node()).children().at(0));
    return use;
}

export class Capture {
    readonly name: string;
    boxed = false;

    constructor(name: string) { this.name = name; }

    read(): string { return this.boxed ? this.name + "[0]" : this.name; }
}

// A capture occurrence identifies the root expression. The depth identifies
// the projection to replace, which can be a strict prefix of the whole use.
export class Captures {
    readonly needsRelease: boolean;
    private readonly arrow: CheckedUse;
    private readonly slots: Capture[] = [];
    private readonly outer: Captures | null;
    private readonly occurrences = new Map<number, number>();

    constructor(plan: Plan, proc: Procedure, arrow: CheckedUse, outer: Captures | null) {
        this.arrow = arrow;
        this.outer = outer;
        const base = plan.prefix + "capture" + decimal(proc.node(arrow.node()).span().start()) + "_";
        let cleanup = false;
        for (let i = 0; i < arrow.captureCount(); i += 1) {
            this.slots.push(new Capture(base + decimal(i)));
            if (proc.module.releases.prepare(plan, proc, arrow.node(), arrow.captureStorage(i))) cleanup = true;
        }
        this.needsRelease = cleanup;
        for (let i = 0; i < arrow.captureUseCount(); i += 1) {
            const start = proc.node(arrow.captureOccurrence(i)).span().start();
            this.occurrences.set(start, i);
        }
    }

    slot(index: number): Capture { return item(this.slots, index); }

    find(plan: Plan, proc: Procedure, site: NodeRef): Capture | null {
        let current = ungroup(plan, proc, site);
        let depth = 0;
        while (true) {
            const kind = current.kind();
            if (kind !== "FieldRead" && kind !== "FieldPlace" && kind !== "FieldCopy"
                && kind !== "IndexRead" && kind !== "IndexCopy" && kind !== "IndexPlace") break;
            current = ungroup(plan, proc, proc.node(current.node()).children().at(0));
            depth += 1;
        }
        const position = proc.node(current.node()).span().start();
        for (let scope: Captures | null = this; scope !== null; scope = scope.outer) {
            const occurrence = scope.occurrences.get(position);
            if (occurrence === undefined || !scope.arrow.captureOccurrence(occurrence).same(current.node())) continue;
            const slot = scope.arrow.captureSlot(occurrence);
            return depth === scope.arrow.captureDepth(slot) ? scope.slot(slot) : null;
        }
        return null;
    }
}
