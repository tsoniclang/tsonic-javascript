import type { Origin } from "@core/origin";
import type { Program } from "@program/program";
import type { ImplicitlyCopyable, uint32 } from "@platform/core";

class TargetCode implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
}

export type { TargetCode };

export const codeRoot = new TargetCode("JS_ROOT");
export const codeName = new TargetCode("JS_NAME");
export const codeProvider = new TargetCode("JS_PROVIDER");
export const codeLimit = new TargetCode("JS_LIMIT");

// The name of a source module and an offset in its text.
export class SourceSite implements ImplicitlyCopyable {
    readonly source: string;
    readonly start: uint32;

    constructor(source: string, start: uint32) {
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

export function siteOf(program: Program, origin: Origin): SourceSite {
    const site = program.site(origin);
    return new SourceSite(program.rows.modules.at(site.module).name, site.start);
}
