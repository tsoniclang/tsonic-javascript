export type JavaScriptOptions = Handle<"JavaScriptOptions">;

export type TargetProfile = "Node" | "NodeWorker";
export type TargetPassing = "Direct" | "Location";
export type TargetCode = "JS_ROOT" | "JS_NAME" | "JS_PROVIDER" | "JS_LIMIT";
export type LinkForm = "native" | "function" | "read" | "write";
export type LinkAccess = "named" | "member" | "default";
export type LinkConversion = "same" | "text" | "null" | "undefined" | "function" | "union";

export interface ExternalSite {
    readonly id: string;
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
export interface JavaScriptBinding {
    readonly id: string;
    readonly name: string;
    readonly specifier: string;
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
export function linkFunction(options: JavaScriptOptions, id: string, form: LinkForm, specifier: string, access: LinkAccess, name: string): void;
export function linkValue(options: JavaScriptOptions, name: LinkConversion, parts: number): void;
export function emitJavaScript(program: Program, options: JavaScriptOptions): JavaScriptEmission;
