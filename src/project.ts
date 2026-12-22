import { move, type ImplicitlyCopyable, type owned, type uint32 } from "./platform/core.js";
import type { InputList } from "./platform/input.js";
import type { List } from "./platform/rows.js";
import type { Convention, JavaScriptArgument, JavaScriptResult, Profile, TargetCode } from "./platform/vocabulary.js";
export type { JavaScriptArgument, JavaScriptResult, TargetCode } from "./platform/vocabulary.js";
import type { CheckedType, DeclarationRef, EntryRef, ModuleKey, ModuleRef, NodeRef, Span } from "@tsonic/host";

// Each mutable parameter carries a selector and a mutable result has a trailing output slot.
export function locationArguments(signature: CheckedType): uint32 {
    let extra: uint32 = signature.resultAccess() === "Mut" ? 1 : 0;
    for (let slot: uint32 = 0; slot < signature.parameterCount(); slot += 1) {
        if (signature.parameterAccess(slot) === "MutArgument") extra += 1;
    }
    return extra;
}

// Evidence covers the identified implementation and its complete load closure.
export class LoadingEvidence implements ImplicitlyCopyable {
    readonly artifact: string;
    readonly dependencyClosure: string;
    readonly importOnlyRun: string;
    readonly inert: boolean;
    readonly profile: Profile;

    constructor(artifact: string, dependencyClosure: string, importOnlyRun: string, inert: boolean,
        profile: Profile) {
        this.profile = profile;
        this.artifact = artifact;
        this.dependencyClosure = dependencyClosure;
        this.importOnlyRun = importOnlyRun;
        this.inert = inert;
    }
}

export class JavaScriptBinding implements ImplicitlyCopyable {
    readonly declaration: DeclarationRef;
    readonly revision: string;
    readonly specifier: string;
    readonly symbol: string;
    readonly evidence: LoadingEvidence;
    readonly convention: Convention;

    constructor(DeclarationRef: owned<DeclarationRef>, revision: string, specifier: string, symbol: string, evidence: LoadingEvidence,
        convention: Convention) {
        this.convention = convention;
        this.declaration = DeclarationRef;
        this.revision = revision;
        this.specifier = specifier;
        this.symbol = symbol;
        this.evidence = evidence;
    }
}

export class JavaScriptSelection implements ImplicitlyCopyable {
    readonly root: ModuleRef;
    readonly name: string;
    readonly entry: EntryRef | null;

    constructor(ModuleRef: owned<ModuleRef>, name: string, EntryRef: owned<EntryRef | null>) {
        this.root = ModuleRef;
        this.name = name;
        this.entry = EntryRef;
    }
}

export class NodeESM {
    readonly selections: InputList<JavaScriptSelection>;
    readonly exports: InputList<EntryRef>;
    readonly bindings: InputList<JavaScriptBinding>;

    readonly worker: boolean;

    constructor(exports: owned<InputList<EntryRef>>, bindings: owned<InputList<JavaScriptBinding>>, worker: boolean,
        selections: owned<InputList<JavaScriptSelection>>) {
        this.selections = move(selections);
        this.worker = worker;
        this.exports = move(exports);
        this.bindings = move(bindings);
    }
}

export class JavaScriptFile {
    readonly path: string;
    readonly text: string;
    readonly source: ModuleKey | null;

    constructor(path: string, text: string, source: ModuleKey | null) {
        this.path = path;
        this.text = text;
        this.source = source;
    }
}

export class JavaScriptExport {
    readonly entry: EntryRef;
    readonly module: string;
    readonly name: string;

    readonly parameters: List<JavaScriptArgument>;
    readonly result: JavaScriptResult;

    constructor(EntryRef: owned<EntryRef>, module: string, name: string, parameters: owned<List<JavaScriptArgument>>, result: JavaScriptResult) {
        this.parameters = move(parameters);
        this.result = result;
        this.entry = EntryRef;
        this.module = module;
        this.name = name;
    }
}

export class JavaScriptProject {
    readonly files: List<JavaScriptFile>;
    readonly exports: List<JavaScriptExport>;
    readonly launcher: string | null;
    readonly bindings: List<JavaScriptBinding>;

    constructor(files: owned<List<JavaScriptFile>>, exports: owned<List<JavaScriptExport>>, launcher: string | null,
        bindings: owned<List<JavaScriptBinding>>) {
        this.files = move(files);
        this.exports = move(exports);
        this.launcher = launcher;
        this.bindings = move(bindings);
    }
}

export class JavaScriptDiagnostic implements ImplicitlyCopyable {
    readonly code: TargetCode;
    readonly message: string;
    readonly node: NodeRef | null;
    readonly span: Span | null;

    constructor(code: TargetCode, message: string, NodeRef: owned<NodeRef | null>, span: Span | null) {
        this.code = code;
        this.message = message;
        this.node = NodeRef;
        this.span = span;
    }
}

export class JavaScriptEmission {
    readonly project: JavaScriptProject | null;
    readonly diagnostic: JavaScriptDiagnostic | null;

    constructor(project: owned<JavaScriptProject | null>, JavaScriptDiagnostic: owned<JavaScriptDiagnostic | null>) {
        this.project = move(project);
        this.diagnostic = JavaScriptDiagnostic;
    }
}
