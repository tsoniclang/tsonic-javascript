import { Id } from "@base/id";
import type { ExternalKey } from "@core/key";
import { appendRow, createList, type List } from "@platform/list";
import type { Entry, External } from "@program/boundary";
import type { Program } from "@program/program";
import type { ModuleKey } from "@source/project";
import { type ImplicitlyCopyable, move, type mut, type uint32 } from "tsonic/core";
import { emitModule } from "./emit/module.js";
import { conventionLocations, conventionValues, ExternalBinding, LoadingEvidence, places, profileMain, profileWorker,
    ProviderFunction } from "./project/bindings.js";
import { emitProject, type JavaScriptEmission } from "./project/emission.js";
import { ExportName, JavaScriptOptions } from "./project/options.js";

// For a caller in JavaScript: positions and texts, and objects that another function of this file returned.

export function createOptions(worker: boolean): JavaScriptOptions { return new JavaScriptOptions(worker ? profileWorker : profileMain); }

export function selectName(options: mut<JavaScriptOptions>, root: uint32, name: string): void {
    options.select(new ExportName(new Id<ModuleKey>(root), name));
}

export function selectEntry(options: mut<JavaScriptOptions>, entry: uint32): void { options.select(new Id<Entry>(entry)); }

// The declaration of an external function: its module, the offset there, its name, and how a module function gets its inputs.
export class ExternalSite implements ImplicitlyCopyable {
    readonly source: string;
    readonly start: uint32;
    readonly name: string;
    readonly locations: boolean;
    readonly arity: uint32;

    constructor(source: string, external: External, loans: uint32) {
        this.source = source;
        this.start = external.rules.start;
        this.name = external.name;
        this.locations = loans !== 0;
        this.arity = external.signature.inputs.count + loans;
    }
}

export function externals(program: Program): List<ExternalSite> {
    let result = createList<ExternalSite>();
    for (let position: uint32 = 0; position < program.rows.externals.count(); position += 1) {
        const row = program.rows.externals.at(new Id<ExternalKey>(position));
        appendRow(result, new ExternalSite(program.rows.modules.at(row.module).name, row, places(program, row)));
    }
    return move(result);
}

export function providerFunction(specifier: string, symbol: string, locations: boolean): ProviderFunction {
    return new ProviderFunction(specifier, symbol, locations ? conventionLocations : conventionValues);
}

// Covers the implementation and everything that is loaded with it.
export function loadingEvidence(artifact: string, dependencyClosure: string, importOnlyRun: string, inert: boolean,
    worker: boolean): LoadingEvidence {
    return new LoadingEvidence(artifact, dependencyClosure, importOnlyRun, inert, worker ? profileWorker : profileMain);
}

export function bindExternal(options: mut<JavaScriptOptions>, external: uint32, revision: string, target: ProviderFunction,
    evidence: LoadingEvidence): void {
    options.bind(new ExternalBinding(new Id<ExternalKey>(external), revision, target, evidence));
}

export function emitJavaScript(program: Program, options: JavaScriptOptions): JavaScriptEmission {
    return emitProject(program, options, emitModule);
}
