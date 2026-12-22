// This separate Tsonic library checks the same public contracts the target consumes.
import type { CheckedProgram, ContextRef, EntryRef, NodeRef } from "@tsonic/host";
import type { uint32 } from "tsonic/core";

export function nodeCount(program: CheckedProgram): uint32 {
    return program.source(program.root().module()).value().nodes().count();
}

export function nodeAt(program: CheckedProgram, i: uint32): NodeRef {
    return program.source(program.root().module()).value().nodes().at(i);
}

export function contextCount(program: CheckedProgram, node: NodeRef): uint32 {
    return program.contexts(node).value().count();
}

export function contextAt(program: CheckedProgram, node: NodeRef, i: uint32): ContextRef {
    return program.contexts(node).value().at(i);
}

export function sourceCall(program: CheckedProgram, node: NodeRef, context: ContextRef, name: string): EntryRef | null {
    const record = program.use(node, context);
    if (!record.ok() || record.value().kind() !== "SourceCall") return null;
    const entry = record.value().entry();
    return program.entry(entry).value().name() === name ? entry : null;
}

export function sameNode(left: NodeRef, right: NodeRef): boolean { return left.same(right); }
export function sameEntry(left: EntryRef, right: EntryRef): boolean { return left.same(right); }

export function argumentCount(program: CheckedProgram, entry: EntryRef): uint32 {
    return program.entry(entry).value().typeArgumentCount();
}

export function staticLow(program: CheckedProgram, entry: EntryRef): uint32 {
    return program.type(program.entry(entry).value().typeArgument(0)).value().staticLow();
}

export function entryAt(program: CheckedProgram, i: uint32): EntryRef { return program.entries().at(i); }
export function bodyOf(program: CheckedProgram, entry: EntryRef): NodeRef { return program.entry(entry).value().body(); }
export function child(program: CheckedProgram, node: NodeRef, i: uint32): NodeRef {
    return program.source(program.root().module()).value().node(node).value().children().at(i);
}

export function endpoint(program: CheckedProgram, entry: EntryRef, node: NodeRef): string {
    return program.use(node, program.entry(entry).value().context()).value().endpoint();
}

export function calleeKind(program: CheckedProgram, entry: EntryRef, node: NodeRef): string {
    const context = program.entry(entry).value().context();
    const callee = program.use(node, context).value().callee();
    return program.use(callee, context).value().kind();
}

export function rootNode(program: CheckedProgram): NodeRef {
    return program.source(program.root().module()).value().root();
}

export function constantKind(program: CheckedProgram, node: NodeRef): string {
    return program.use(node, program.contexts(node).value().at(0)).value().constant().kind();
}
export function constantHigh(program: CheckedProgram, node: NodeRef): uint32 {
    return program.use(node, program.contexts(node).value().at(0)).value().constant().high();
}
export function constantLow(program: CheckedProgram, node: NodeRef): uint32 {
    return program.use(node, program.contexts(node).value().at(0)).value().constant().low();
}
