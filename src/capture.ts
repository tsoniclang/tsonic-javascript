import type { CheckedUse, NodeRef } from "@tsonic/host";
import { ungroup } from "./locations.js";
import type { Plan, Procedure } from "./plan.js";
import { decimal } from "./text.js";

// A capture occurrence identifies the root expression. The depth identifies
// the projection to replace, which can be a strict prefix of the whole use.
export class Captures {
    private readonly arrow: CheckedUse;
    private readonly prefix: string;
    private readonly outer: Captures | null;
    private readonly occurrences = new Map<number, number>();

    constructor(proc: Procedure, prefix: string, arrow: CheckedUse, outer: Captures | null) {
        this.arrow = arrow;
        this.outer = outer;
        this.prefix = prefix + "capture" + decimal(proc.node(arrow.node()).span().start()) + "_";
        for (let i = 0; i < arrow.captureUseCount(); i += 1) {
            const start = proc.node(arrow.captureOccurrence(i)).span().start();
            this.occurrences.set(start, i);
        }
    }

    name(slot: number): string { return this.prefix + decimal(slot); }

    find(plan: Plan, proc: Procedure, site: NodeRef): string | null {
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
            return depth === scope.arrow.captureDepth(slot) ? scope.name(slot) : null;
        }
        return null;
    }
}
