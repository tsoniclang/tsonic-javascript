import { Id } from "@base/id";
import { PairIndex } from "@base/pair-index";
import { TextIndex } from "@base/text-index";
import type { InstanceId } from "@core/key";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import type { Entry } from "@program/boundary";
import type { Program } from "@program/program";
import type { ModuleId } from "@source/project";
import { type ImplicitlyCopyable, is, move, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { concat } from "../platform/format.js";
import { codeName, codeRoot, JavaScriptDiagnostic, siteOf } from "./diagnostic.js";
import { type ExportChoice, ExportName, type JavaScriptOptions } from "./options.js";

// A function that the output of a module exports to the caller.
export class Publication implements ImplicitlyCopyable {
    readonly module: ModuleId;
    readonly name: string;
    readonly instance: InstanceId;

    constructor(module: ModuleId, name: string, instance: InstanceId) {
        this.module = module;
        this.name = name;
        this.instance = instance;
    }
}

// The names that each module exports.
export class ExportedNames {
    private words: TextIndex;
    private taken: PairIndex;

    constructor() {
        this.words = new TextIndex(0xffff_fff0);
        this.taken = new PairIndex();
    }

    // False if the module exports something else under this name.
    take(this: mut<ExportedNames>, module: ModuleId, name: string): boolean {
        const word = this.words.intern(name);
        if (word === null) throw new Error("Too many exported names");
        return this.taken.insert(module.position, word, 0) === null;
    }
}

// The promise of a dynamic import would call an export with this name.
export function callable(name: string): boolean { return name === "then"; }

export class Publications {
    rows: List<Publication>;
    private names: ExportedNames;

    constructor() {
        this.rows = createList<Publication>();
        this.names = new ExportedNames();
    }

    add(this: mut<Publications>, program: Program, row: Publication): JavaScriptDiagnostic | null {
        const origin = program.rows.instances.at(row.instance).origin;
        if (callable(row.name)) {
            return new JavaScriptDiagnostic(codeName, "Export then under a different name for safe dynamic import", siteOf(program, origin));
        }
        if (!this.names.take(row.module, row.name)) {
            return new JavaScriptDiagnostic(codeName, concat("Several selected entries export ", row.name), siteOf(program, origin));
        }
        appendRow(this.rows, row);
        return null;
    }
}

function refuse(message: string): JavaScriptDiagnostic { return new JavaScriptDiagnostic(codeRoot, message, null); }

// The only function that the root exports under this name.
function named(program: Program, choice: ExportName): Publication | JavaScriptDiagnostic {
    if (choice.root.position >= program.rows.modules.count()) return refuse("Selected module is not a library root");
    let found: InstanceId | null = null;
    for (let position: uint32 = 0; position < program.rows.entries.count(); position += 1) {
        const entry = program.rows.entries.at(new Id<Entry>(position));
        if (!entry.root.same(choice.root) || entry.name !== choice.name) continue;
        if (found !== null && !found.same(entry.instance)) {
            return new JavaScriptDiagnostic(codeName, concat("Several concrete entries for export ", choice.name), null);
        }
        found = entry.instance;
    }
    if (found !== null) return new Publication(choice.root, choice.name, found);
    const module = program.rows.modules.at(choice.root).name;
    return refuse(concat(concat("Missing concrete function export ", choice.name), concat(" in ", module)));
}

function choose(program: Program, choice: ExportChoice): Publication | JavaScriptDiagnostic {
    if (is<ExportName>(choice)) return named(program, choice);
    if (choice.position >= program.rows.entries.count()) return refuse("Entry belongs to another checked program");
    const entry = program.rows.entries.at(choice);
    return new Publication(entry.root, entry.name, entry.instance);
}

// The functions that the caller can use: `main` of an application, or what was selected from the roots of a library.
export function selectExports(program: Program, options: JavaScriptOptions): Publications | JavaScriptDiagnostic {
    let result = new Publications();
    const count = rowCount(options.exports);
    const main = program.main;
    if (main !== null) {
        if (count !== 0) return refuse("Application emission uses the selected main entry");
        const instance = program.rows.instances.at(main);
        const refused = result.add(program, new Publication(instance.module, instance.name, main));
        if (refused !== null) return refused;
        return move(result);
    }
    if (count === 0) return refuse("Select concrete exported library entries");
    for (let position: uint32 = 0; position < count; position += 1) {
        const row = choose(program, rowAt(options.exports, position));
        if (is<JavaScriptDiagnostic>(row)) return row;
        const refused = result.add(program, row);
        if (refused !== null) return refused;
    }
    return move(result);
}
