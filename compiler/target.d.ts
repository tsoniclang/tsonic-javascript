export type JavaScriptOptions = Handle<"JavaScriptOptions">;
export type ProviderFunction = Handle<"ProviderFunction">;
export type LoadingEvidence = Handle<"LoadingEvidence">;

export type TargetProfile = "Node" | "NodeWorker";
export type TargetPassing = "Direct" | "Location";
export type TargetCode = "JS_ROOT" | "JS_NAME" | "JS_PROVIDER" | "JS_LIMIT";

export interface ExternalSite {
    readonly instance: string;
    readonly source: string;
    readonly start: number;
    readonly name: string;
    readonly locations: boolean;
    readonly arity: number;
}
export interface JavaScriptFile { readonly path: string; readonly text: string }
export interface JavaScriptExport {
    readonly module: string;
    readonly name: string;
    readonly parameters: readonly TargetPassing[];
    readonly result: TargetPassing;
}
export interface BindingEvidence {
    readonly artifact: string;
    readonly dependencyClosure: string;
    readonly importOnlyRun: string;
    readonly inert: boolean;
    readonly profile: TargetProfile;
}
export interface JavaScriptBinding {
    readonly source: string;
    readonly start: number;
    readonly revision: string;
    readonly specifier: string;
    readonly symbol: string;
    readonly convention: "Values" | "Locations";
    readonly evidence: BindingEvidence;
}
export interface JavaScriptProject {
    readonly files: readonly JavaScriptFile[];
    readonly runtime: readonly string[];
    readonly profile: TargetProfile;
    readonly launcher: string | null;
    readonly exports: readonly JavaScriptExport[];
    readonly bindings: readonly JavaScriptBinding[];
}
export interface JavaScriptDiagnostic {
    readonly code: TargetCode;
    readonly message: string;
    readonly site: { readonly source: string; readonly start: number } | null;
}
export type JavaScriptEmission =
    | { readonly project: JavaScriptProject; readonly diagnostic: null }
    | { readonly project: null; readonly diagnostic: JavaScriptDiagnostic };

export function createOptions(worker: boolean): JavaScriptOptions;
export function selectName(options: JavaScriptOptions, root: number, name: string): void;
export function selectEntry(options: JavaScriptOptions, entry: number): void;
export function externals(program: Program): readonly ExternalSite[];
export function providerFunction(specifier: string, symbol: string, locations: boolean): ProviderFunction;
export function loadingEvidence(artifact: string, dependencyClosure: string, importOnlyRun: string, inert: boolean,
    worker: boolean): LoadingEvidence;
export function bindExternal(options: JavaScriptOptions, external: number, revision: string, target: ProviderFunction,
    evidence: LoadingEvidence): void;
export function emitJavaScript(program: Program, options: JavaScriptOptions): JavaScriptEmission;
