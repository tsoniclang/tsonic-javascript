import type { CheckedProgram, CheckedUse, ContextRef, NodeRef, SourceUnit } from "@tsonic/host";
import { type borrow, type ImplicitlyCopyable, type mut, type origins, type uint32 } from "./platform/core.js";
import { appendRow, createList, editRow, item, rowCount, type List } from "./platform/rows.js";
import { concat, decimal, join4 } from "./text.js";

export class Capture implements ImplicitlyCopyable {
    readonly name: string;
    boxed: boolean;

    constructor(name: string) {
        this.name = name;
        this.boxed = false;
    }

    read(): string { return this.boxed ? concat(this.name, "[0]") : this.name; }
}

class Occurrence {
    readonly node: origins<NodeRef, NodeRef>;
    readonly depth: uint32;
    readonly slot: uint32;

    constructor(NodeRef: NodeRef, depth: uint32, slot: uint32) {
        this.node = NodeRef;
        this.depth = depth;
        this.slot = slot;
    }
}

class Scope {
    readonly outer: uint32 | null;
    readonly needsRelease: boolean;
    readonly first: uint32;
    occurrences: List<Occurrence>;

    constructor(first: uint32, outer: uint32 | null, cleanup: boolean, arrow: CheckedUse) {
        this.first = first;
        this.outer = outer;
        this.needsRelease = cleanup;
        this.occurrences = createList<Occurrence>();
        for (let i: uint32 = 0; i < arrow.captureUseCount(); i += 1) {
            const slot = arrow.captureSlot(i);
            appendRow(this.occurrences, new Occurrence(arrow.captureOccurrence(i), arrow.captureDepth(slot), first + slot));
        }
    }
}

class Environment {
    readonly arrow: origins<NodeRef, NodeRef>;
    readonly scope: uint32;

    constructor(NodeRef: NodeRef, scope: uint32) {
        this.arrow = NodeRef;
        this.scope = scope;
    }
}

// A capture occurrence identifies the root expression. The depth identifies
// the projection to replace, which can be a strict prefix of the whole use.
export class Captures {
    private slots: List<Capture>;
    private scopes: List<Scope>;
    private arrows: List<Environment>;

    constructor() {
        this.slots = createList<Capture>();
        this.scopes = createList<Scope>();
        this.arrows = createList<Environment>();
    }

    create(this: mut<Captures>, prefix: string, position: uint32, arrow: CheckedUse, outer: uint32 | null, cleanup: boolean): uint32 {
        const base = join4(prefix, "capture", decimal(position), "_");
        const first = rowCount(this.slots);
        const index = rowCount(this.scopes);
        for (let i: uint32 = 0; i < arrow.captureCount(); i += 1) {
            appendRow(this.slots, new Capture(concat(base, decimal(i))));
        }
        appendRow(this.scopes, new Scope(first, outer, cleanup, arrow));
        return index;
    }

    associate(this: mut<Captures>, arrow: NodeRef, scope: uint32): void {
        appendRow(this.arrows, new Environment(arrow, scope));
    }

    environment(arrow: NodeRef): uint32 | null {
        for (let i: uint32 = 0; i < rowCount(this.arrows); i += 1) {
            const row = item(this.arrows, i);
            if (row.arrow.same(arrow)) return row.scope;
        }
        return null;
    }

    needsRelease(arrow: NodeRef): boolean {
        const index = this.environment(arrow);
        return index !== null && item(this.scopes, index).needsRelease;
    }

    slot(scope: uint32, index: uint32): borrow<Capture, this> {
        return item(this.slots, item(this.scopes, scope).first + index);
    }

    box(this: mut<Captures>, index: uint32): void { editRow(this.slots, index).boxed = true; }

    at(index: uint32): borrow<Capture, this> { return item(this.slots, index); }

    find(program: CheckedProgram, source: SourceUnit, context: ContextRef, start: uint32, site: NodeRef): uint32 | null {
        return this.project(program, source, context, start, site, 0);
    }

    private project(program: CheckedProgram, source: SourceUnit, context: ContextRef, start: uint32, node: NodeRef,
        depth: uint32): uint32 | null {
        const kind = program.use(node, context).value().kind();
        if (kind === "Group" || kind === "FieldRead" || kind === "FieldPlace" || kind === "FieldCopy"
            || kind === "IndexRead" || kind === "IndexCopy" || kind === "IndexPlace") {
            const child = source.node(node);
            const next = kind === "Group" ? depth : depth + 1;
            return this.project(program, source, context, start, child.value().children().at(0), next);
        }
        let index: uint32 | null = start;
        while (index !== null) {
            const scope: borrow<Scope> = item(this.scopes, index);
            for (let i: uint32 = 0; i < rowCount(scope.occurrences); i += 1) {
                const row = item(scope.occurrences, i);
                if (row.node.same(node)) return depth === row.depth ? row.slot : null;
            }
            index = scope.outer;
        }
        return null;
    }
}
