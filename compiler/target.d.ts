export type EntryRef = Handle<"EntryRef">;
export type JavaScriptSelection = Handle<"JavaScriptSelection">;
export type NodeESM = Handle<"NodeESM">;
export type JavaScriptArgument = "Direct" | "Cell" | "Location";
export type JavaScriptResult = "Direct" | "Location";
export type TargetCode = "JS_ROOT" | "JS_NAME" | "JS_PROVIDER" | "JS_LOCATION" | "JS_OPERATION" | "JS_LIMIT";

export interface SourceSite { readonly source: string; readonly start: number }
export interface LoadingEvidence {
    readonly artifact: string;
    readonly dependencyClosure: string;
    readonly importOnlyRun: string;
    readonly inert: boolean;
    readonly profile: "Node" | "NodeWorker";
}
export interface JavaScriptBinding {
    readonly declaration: Handle<"DeclarationRef">;
    readonly revision: string;
    readonly specifier: string;
    readonly symbol: string;
    readonly evidence: LoadingEvidence;
    readonly convention: "Values" | "Locations";
}
export interface JavaScriptFile {
    readonly path: string;
    readonly text: string;
    readonly source: ModuleKey | null;
}
export interface JavaScriptExport {
    readonly entry: EntryRef;
    readonly module: string;
    readonly name: string;
    readonly parameters: readonly JavaScriptArgument[];
    readonly result: JavaScriptResult;
}
export interface JavaScriptProject {
    readonly files: readonly JavaScriptFile[];
    readonly exports: readonly JavaScriptExport[];
    readonly launcher: string | null;
    readonly bindings: readonly JavaScriptBinding[];
}
export interface JavaScriptDiagnostic {
    readonly code: TargetCode;
    readonly message: string;
    readonly node: Handle<"NodeRef"> | null;
    readonly span: Handle<"Span"> | null;
}
export type JavaScriptEmission =
    | { readonly project: JavaScriptProject; readonly diagnostic: null }
    | { readonly project: null; readonly diagnostic: JavaScriptDiagnostic };

interface Provider { readonly binding: JavaScriptBinding; readonly arity: number }
export function emitJavaScript(program: CheckedProgram, options: NodeESM): JavaScriptEmission;
export function compilerSelection(program: CheckedProgram, root: number, name: string): JavaScriptSelection;
export function publicEntry(program: CheckedProgram, index: number, root: number): EntryRef | null;
export function nodeEvidence(artifact: string, closure: string, witness: string): LoadingEvidence;
export function nodeProvider(program: CheckedProgram, index: number, evidence: LoadingEvidence): Provider | null;
export function bindingSite(program: CheckedProgram, binding: JavaScriptBinding): SourceSite;
export function diagnosticSite(diagnostic: JavaScriptDiagnostic): SourceSite | null;
export function nodeOptions(entries: readonly EntryRef[], providers: readonly JavaScriptBinding[],
    selections: readonly JavaScriptSelection[]): NodeESM;
export function externalSite(program: CheckedProgram, index: number): SourceSite | null;
export function projectProvider(program: CheckedProgram, index: number, revision: string, specifier: string, symbol: string,
    artifact: string, closure: string, witness: string, inert: boolean, worker: boolean, locations: boolean): JavaScriptBinding;
export function projectOptions(providers: readonly JavaScriptBinding[], selections: readonly JavaScriptSelection[],
    worker: boolean, entries: readonly EntryRef[]): NodeESM;
