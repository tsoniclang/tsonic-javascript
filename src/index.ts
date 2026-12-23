import { Id } from "@base/id";
import type { ExternalKey } from "@core/key";
import { type ImplicitlyCopyable, invalidRange, isUint32, move, type mut, type uint32 } from "@platform/core";
import { appendRow, createList, type List } from "@platform/list";
import type { Entry, External, Module } from "@program/boundary";
import type { Program } from "@program/program";
import type { ModuleKey } from "@source/project";
import { emitProject, type JavaScriptEmission } from "./project/emission.js";
import { accessOf, conversionOf, formOf, LibraryExport, places } from "./selection/library.js";
import { ExportName, JavaScriptOptions, profileMain, profileWorker } from "./selection/options.js";

// For a caller in JavaScript: positions and texts, and objects that another function of this file returned.

// Nothing after this file asks whether a position is an unsigned number of 32 bits.
function position(value: uint32): uint32 {
    if (!isUint32(value)) invalidRange("Invalid position");
    return value;
}

export function createOptions(worker: boolean): JavaScriptOptions { return new JavaScriptOptions(worker ? profileWorker : profileMain); }

export function selectName(options: mut<JavaScriptOptions>, root: uint32, name: string): void {
    options.select(new ExportName(new Id<ModuleKey>(position(root)), name));
}

export function selectEntry(options: mut<JavaScriptOptions>, entry: uint32): void { options.select(new Id<Entry>(position(entry))); }

// A function without a body: its id, its package, its module, the offset there, its name, and how a native file gets its inputs.
export class ExternalSite implements ImplicitlyCopyable {
    readonly id: string;
    readonly instance: string;
    readonly source: string;
    readonly start: uint32;
    readonly name: string;
    readonly locations: boolean;
    readonly arity: uint32;

    constructor(program: Program, external: External) {
        const module: Module = program.rows.modules.at(external.module);
        const loans = places(program, external);
        this.id = external.rules.id;
        this.instance = module.packageInstance;
        this.source = module.name;
        this.start = program.site(external.origin).start;
        this.name = external.name;
        this.locations = loans !== 0;
        this.arity = external.signature.inputs.count + loans;
    }
}

export function externals(program: Program): List<ExternalSite> {
    let result = createList<ExternalSite>();
    for (let position: uint32 = 0; position < program.rows.externals.count(); position += 1) {
        appendRow(result, new ExternalSite(program, program.rows.externals.at(new Id<ExternalKey>(position))));
    }
    return move(result);
}

// How the output reaches the function with this id. Its conversions follow with `linkValue`.
export function linkFunction(options: mut<JavaScriptOptions>, id: string, form: string, specifier: string, access: string, name: string): void {
    const found = accessOf(access);
    options.links.add(id, formOf(form), new LibraryExport(specifier, found, name));
}

// The next conversion of the last link: one for each input, then one for the result, each followed by its parts.
export function linkValue(options: mut<JavaScriptOptions>, name: string, parts: uint32): void {
    options.links.convert(conversionOf(name, position(parts)));
}

export function emitJavaScript(program: Program, options: JavaScriptOptions): JavaScriptEmission {
    return emitProject(program, options);
}
