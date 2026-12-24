import type { Origin } from "@core/origin";
import type { Program } from "@program/program";
import { type Error, type ImplicitlyCopyable, move, type owned, type uint32 } from "@platform/core";

class TargetCode implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
}

export type { TargetCode };

export const codeRoot = new TargetCode("JS_ROOT");
export const codeName = new TargetCode("JS_NAME");
export const codeEntry = new TargetCode("JS_ENTRY");
export const codeProvider = new TargetCode("JS_PROVIDER");
export const codeLimit = new TargetCode("JS_LIMIT");
// A mistake in this repository, and none of the program.
export const codeInternal = new TargetCode("JS_INTERNAL");

// The package and the name of a source module, and an offset in its text. Two packages can have modules with the same name.
export class SourceSite implements ImplicitlyCopyable {
    readonly instance: string;
    readonly source: string;
    readonly start: uint32;

    constructor(instance: string, source: string, start: uint32) {
        this.instance = instance;
        this.source = source;
        this.start = start;
    }
}

// Why a program that the frontend accepted cannot be emitted. The site is null if the options are the cause.
export class JavaScriptDiagnostic implements ImplicitlyCopyable {
    readonly code: string;
    readonly message: string;
    readonly site: SourceSite | null;

    constructor(code: TargetCode, message: string, site: SourceSite | null) {
        this.code = code.label;
        this.message = message;
        this.site = site;
    }
}

// An error that stopped the emission, and what was written then. Only the caller can read the text of the error.
export class InternalError {
    readonly diagnostic: JavaScriptDiagnostic;
    readonly cause: Error;

    constructor(diagnostic: JavaScriptDiagnostic, cause: owned<Error>) {
        this.diagnostic = diagnostic;
        this.cause = move(cause);
    }
}

export function siteOf(program: Program, origin: Origin): SourceSite {
    const site = program.site(origin);
    const module = program.rows.modules.at(site.module);
    return new SourceSite(module.packageInstance, module.name, site.start);
}
