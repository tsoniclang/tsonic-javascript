import type { borrow, origins, uint32 } from "./platform/core.js";
import type { CheckedProgram, CheckedUse, CheckedEntry, EntryRef, NodeRef, Read, SourceUnit, TypeRef } from "@tsonic/host";
import type { NodeESM } from "./project.js";

// The checked inputs stay live independently of the mutable output plan.
export class Frame {
    readonly program: borrow<CheckedProgram, CheckedProgram>;
    readonly options: borrow<NodeESM, NodeESM>;
    readonly id: uint32;
    readonly entry: origins<Read<CheckedEntry>, CheckedProgram>;
    readonly source: origins<Read<SourceUnit>, CheckedProgram>;
    readonly result: TypeRef;

    constructor(CheckedProgram: CheckedProgram, NodeESM: NodeESM, id: uint32, ref: EntryRef, TypeRef: TypeRef) {
        this.program = CheckedProgram;
        this.options = NodeESM;
        this.id = id;
        this.entry = CheckedProgram.entry(ref);
        const declaration = CheckedProgram.declaration(this.entry.value().declaration());
        this.source = CheckedProgram.source(declaration.value().module());
        this.result = TypeRef;
    }

    use(site: NodeRef): origins<Read<CheckedUse>, this> {
        return this.program.use(site, this.entry.value().context());
    }
}
