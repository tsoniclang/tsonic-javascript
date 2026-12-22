import type { DeclarationRef, EntryRef, ModuleKey, ModuleRef, NodeRef, Span } from "@tsonic/host";

// Evidence covers the identified implementation and its complete load closure.
export class LoadingEvidence {
    readonly artifact: string;
    readonly dependencyClosure: string;
    readonly importOnlyRun: string;
    readonly inert: boolean;
    readonly profile: "Node" | "NodeWorker";

    constructor(artifact: string, dependencyClosure: string, importOnlyRun: string, inert: boolean,
        profile: "Node" | "NodeWorker" = "Node") {
        this.profile = profile;
        this.artifact = artifact;
        this.dependencyClosure = dependencyClosure;
        this.importOnlyRun = importOnlyRun;
        this.inert = inert;
    }
}

export class JavaScriptBinding {
    readonly declaration: DeclarationRef;
    readonly revision: string;
    readonly specifier: string;
    readonly symbol: string;
    readonly evidence: LoadingEvidence;
    readonly convention: "Values" | "Locations";

    constructor(declaration: DeclarationRef, revision: string, specifier: string, symbol: string, evidence: LoadingEvidence,
        convention: "Values" | "Locations" = "Values") {
        this.convention = convention;
        this.declaration = declaration;
        this.revision = revision;
        this.specifier = specifier;
        this.symbol = symbol;
        this.evidence = evidence;
    }
}

export class JavaScriptSelection {
    readonly root: ModuleRef;
    readonly name: string;
    readonly entry: EntryRef | null;

    constructor(root: ModuleRef, name: string, entry: EntryRef | null = null) {
        this.root = root;
        this.name = name;
        this.entry = entry;
    }
}

export class NodeESM {
    readonly selections: readonly JavaScriptSelection[];
    readonly exports: readonly EntryRef[];
    readonly bindings: readonly JavaScriptBinding[];

    readonly worker: boolean;

    constructor(exports: readonly EntryRef[], bindings: readonly JavaScriptBinding[], worker = false,
        selections: readonly JavaScriptSelection[] = []) {
        this.selections = selections;
        this.worker = worker;
        this.exports = exports;
        this.bindings = bindings;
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

export type JavaScriptArgument = "Direct" | "Cell" | "Location";
export type JavaScriptResult = "Direct" | "Location";

export class JavaScriptExport {
    readonly entry: EntryRef;
    readonly module: string;
    readonly name: string;

    readonly parameters: readonly JavaScriptArgument[];
    readonly result: JavaScriptResult;

    constructor(entry: EntryRef, module: string, name: string, parameters: readonly JavaScriptArgument[], result: JavaScriptResult) {
        this.parameters = parameters;
        this.result = result;
        this.entry = entry;
        this.module = module;
        this.name = name;
    }
}

export class JavaScriptProject {
    readonly files: readonly JavaScriptFile[];
    readonly exports: readonly JavaScriptExport[];
    readonly launcher: string | null;
    readonly bindings: readonly JavaScriptBinding[];

    constructor(files: readonly JavaScriptFile[], exports: readonly JavaScriptExport[], launcher: string | null,
        bindings: readonly JavaScriptBinding[]) {
        this.files = files;
        this.exports = exports;
        this.launcher = launcher;
        this.bindings = bindings;
    }
}

export type TargetCode = "JS_ROOT" | "JS_NAME" | "JS_PROVIDER" | "JS_LOCATION" | "JS_OPERATION" | "JS_LIMIT";

export class JavaScriptDiagnostic {
    readonly code: TargetCode;
    readonly message: string;
    readonly node: NodeRef | null;
    readonly span: Span | null;

    constructor(code: TargetCode, message: string, node: NodeRef | null, span: Span | null) {
        this.code = code;
        this.message = message;
        this.node = node;
        this.span = span;
    }
}

export class JavaScriptEmission {
    readonly project: JavaScriptProject | null;
    readonly diagnostic: JavaScriptDiagnostic | null;

    private constructor(project: JavaScriptProject | null, diagnostic: JavaScriptDiagnostic | null) {
        this.project = project;
        this.diagnostic = diagnostic;
    }

    static emitted(project: JavaScriptProject): JavaScriptEmission { return new JavaScriptEmission(project, null); }
    static refused(diagnostic: JavaScriptDiagnostic): JavaScriptEmission { return new JavaScriptEmission(null, diagnostic); }
}
