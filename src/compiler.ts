// Typed public operations used by the Node compiler build in every generation.
import type { CheckedProgram, EntryRef, Outcome } from "@tsonic/host";
import { Error, move, type borrow, type owned, type uint32 } from "./platform/core.js";
import type { InputList } from "./platform/input.js";
import { JavaScriptBinding, JavaScriptSelection, LoadingEvidence, NodeESM } from "./project.js";

export function checkedProgram(result: Outcome): borrow<CheckedProgram> {
    return result.program();
}

export function compilerSelection(program: CheckedProgram, root: uint32, name: string): JavaScriptSelection {
    return new JavaScriptSelection(program.root().libraryModule(root), name, null);
}

export function publicEntry(program: CheckedProgram, index: uint32, root: uint32): EntryRef | null {
    const ref = program.entries().at(index);
    const declaration = program.declaration(program.entry(ref).value().declaration());
    const row = declaration.value();
    if (!row.exported() || row.containingDeclaration() !== null || !row.module().same(program.root().libraryModule(root))) return null;
    return ref;
}

export function nodeEvidence(artifact: string, closure: string, witness: string): LoadingEvidence {
    return new LoadingEvidence(artifact, closure, witness, true, "Node");
}

class Provider {
    readonly binding: JavaScriptBinding;
    readonly arity: uint32;

    constructor(binding: JavaScriptBinding, arity: uint32) {
        this.binding = binding;
        this.arity = arity;
    }
}

export function nodeProvider(program: CheckedProgram, index: uint32, evidence: LoadingEvidence): Provider | null {
    const ref = program.declarations().at(index);
    const read = program.declaration(ref);
    const row = read.value();
    const contract = row.external();
    if (contract === null) return null;
    const type = program.type(row.declaredType());
    const signature = type.value();
    let extra: uint32 = signature.resultAccess() === "Mut" ? 1 : 0;
    for (let slot: uint32 = 0; slot < signature.parameterCount(); slot += 1) {
        if (signature.parameterAccess(slot) === "MutArgument") extra += 1;
    }
    const binding = new JavaScriptBinding(ref, contract.revision(), "./platform.mjs", row.name(), evidence,
        extra === 0 ? "Values" : "Locations");
    return new Provider(binding, signature.parameterCount() + extra);
}

export class BindingSite {
    readonly source: string;
    readonly start: uint32;

    constructor(source: string, start: uint32) {
        this.source = source;
        this.start = start;
    }
}

export function bindingSite(program: CheckedProgram, binding: JavaScriptBinding): BindingSite {
    const declaration = program.declaration(binding.declaration);
    const contract = declaration.value().external();
    if (contract === null) throw new Error("Missing checked external contract");
    const source = program.source(declaration.value().module()).value().key().module();
    return new BindingSite(source, contract.start());
}

export function nodeOptions(entries: owned<InputList<EntryRef>>, providers: owned<InputList<JavaScriptBinding>>,
    selections: owned<InputList<JavaScriptSelection>>): NodeESM {
    return new NodeESM(move(entries), move(providers), false, move(selections));
}
