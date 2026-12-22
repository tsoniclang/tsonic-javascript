import type { DeclarationRef, EntryRef, ModuleRef } from "@tsonic/host";
import { JavaScriptBinding as Binding, JavaScriptSelection as Selection, LoadingEvidence as Evidence, NodeESM as Options }
    from "../project.js";
import type { Convention, Profile } from "./vocabulary.js";

// Optional arguments are a convenience for the package's JavaScript callers.
export class LoadingEvidence extends Evidence {
    constructor(artifact: string, dependencyClosure: string, importOnlyRun: string, inert: boolean, profile: Profile = "Node") {
        super(artifact, dependencyClosure, importOnlyRun, inert, profile);
    }
}

export class JavaScriptBinding extends Binding {
    constructor(declaration: DeclarationRef, revision: string, specifier: string, symbol: string, evidence: Evidence,
        convention: Convention = "Values") {
        super(declaration, revision, specifier, symbol, evidence, convention);
    }
}

export class JavaScriptSelection extends Selection {
    constructor(root: ModuleRef, name: string, entry: EntryRef | null = null) { super(root, name, entry); }
}

export class NodeESM extends Options {
    constructor(exports: readonly EntryRef[], bindings: readonly Binding[], worker = false, selections: readonly Selection[] = []) {
        super(exports, bindings, worker, selections);
    }
}
