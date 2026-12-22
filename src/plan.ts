import type { CheckedDeclaration, CheckedProgram, CheckedType, CheckedUse, DeclarationRef, EntryRef, NodeRef,
    Read, TypeRef } from "@tsonic/host";
import { Homes } from "./homes.js";
import { inputAt, inputCount } from "./platform/input.js";
import { type borrow, Error, move, type mut, type origins, type uint32 } from "./platform/core.js";
import { type List, appendRow, createList, editRow, item, rowCount } from "./platform/rows.js";
import { findName } from "./platform/names.js";
import type { MutexOperation } from "./platform/vocabulary.js";
import { OutputModule, Procedure } from "./procedure.js";
import { JavaScriptDiagnostic, locationArguments, type JavaScriptSelection, type NodeESM, type TargetCode } from "./project.js";
import { Units, register } from "./units.js";
import { Unions } from "./unions.js";
import { concat, decimal, join3, join4, join5, nonblank, quote } from "./text.js";

export type { Procedure } from "./procedure.js";

export function ungroup(CheckedProgram: CheckedProgram, proc: Procedure, start: NodeRef): origins<Read<CheckedUse>, CheckedProgram> {
    let use = CheckedProgram.use(start, proc.context);
    while (use.value().kind() === "Group") {
        const unit = CheckedProgram.source(proc.source);
        const row = unit.value().node(use.value().node());
        use = CheckedProgram.use(row.value().children().at(0), proc.context);
    }
    return move(use);
}

class Publication {
    readonly module: uint32;
    readonly name: string;
    readonly proc: uint32;

    constructor(module: uint32, name: string, proc: uint32) {
        this.module = module;
        this.name = name;
        this.proc = proc;
    }
}

export class Plan {
    homes: Homes;
    publications: List<Publication>;
    readonly program: borrow<CheckedProgram, CheckedProgram>;
    unions: Unions;
    readonly options: borrow<NodeESM, NodeESM>;
    modules: List<OutputModule>;
    private units: Units;
    entries: List<Procedure>;
    bindings: List<uint32>;
    private slots: List<DeclarationRef>;
    private fields: List<DeclarationRef>;
    private grants: List<uint32>;
    readonly prefix: string;
    diagnostic: JavaScriptDiagnostic | null;
    main: uint32 | null;

    constructor(CheckedProgram: CheckedProgram, NodeESM: NodeESM) {
        this.program = CheckedProgram;
        this.options = NodeESM;
        this.homes = new Homes();
        this.publications = createList<Publication>();
        this.modules = createList<OutputModule>();
        this.entries = createList<Procedure>();
        this.bindings = createList<uint32>();
        this.unions = new Unions();
        this.slots = createList<DeclarationRef>();
        this.fields = createList<DeclarationRef>();
        this.grants = createList<uint32>();
        this.diagnostic = null;
        this.main = null;
        this.units = new Units(CheckedProgram);
        this.prefix = this.units.prefix;
    }

    refuse(this: mut<Plan>, code: TargetCode, message: string, proc: uint32 | null, site: NodeRef | null): void {
        if (this.diagnostic !== null) return;
        if (proc === null || site === null) {
            this.diagnostic = new JavaScriptDiagnostic(code, message, null, null);
            return;
        }
        const unit = this.program.source(item(this.entries, proc).source);
        const node = unit.value().node(site);
        this.diagnostic = new JavaScriptDiagnostic(code, message, site, node.value().span());
    }

    private rejectEntry(this: mut<Plan>, code: TargetCode, message: string, id: uint32): void {
        const site = this.program.entry(item(this.entries, id).ref).value().functionNode();
        this.refuse(code, message, id, site);
    }

    use(proc: Procedure, site: NodeRef): origins<Read<CheckedUse>, this> {
        return this.program.use(site, proc.context);
    }

    declaration(ref: DeclarationRef): origins<Read<CheckedDeclaration>, this> { return this.program.declaration(ref); }
    type(ref: TypeRef): origins<Read<CheckedType>, this> { return this.program.type(ref); }

    grant(this: mut<Plan>, field: DeclarationRef): uint32 {
        for (let i: uint32 = 0; i < rowCount(this.fields); i += 1) {
            if (item(this.fields, i).same(field)) return item(this.grants, i);
        }
        const grant = this.homes.create();
        appendRow(this.fields, field);
        appendRow(this.grants, grant);
        return grant;
    }

    slot(this: mut<Plan>, ref: DeclarationRef): string {
        const size = rowCount(this.slots);
        for (let i: uint32 = 0; i < size; i += 1) {
            if (item(this.slots, i).same(ref)) return concat("m", decimal(i));
        }
        appendRow(this.slots, ref);
        return concat("m", decimal(size));
    }

    private module(this: mut<Plan>, index: uint32): uint32 {
        const prior = this.units.output(index);
        if (prior !== null) return prior;
        const position = rowCount(this.modules);
        appendRow(this.modules, new OutputModule(index, position, this.prefix));
        this.units.install(index, position);
        return position;
    }

    output(this: mut<Plan>, proc: uint32): mut<OutputModule, this> {
        const module = item(this.entries, proc).module;
        return editRow(this.modules, module);
    }

    require(this: mut<Plan>, ref: EntryRef): uint32 {
        const row = this.program.entry(ref);
        const entry = row.value();
        const declaration = this.declaration(entry.declaration());
        const source = declaration.value().module();
        const unit = this.units.index(this.program, source);
        const position = decimal(this.program.source(source).value().node(entry.functionNode()).value().span().start());
        const module = this.module(unit);
        // Concrete specializations share one source site. Only the checked
        // reference identifies the selected executable entry.
        const size = item(this.modules, module).procedures.count(position);
        for (let i: uint32 = 0; i < size; i += 1) {
            const slot = item(this.modules, module).procedures.at(position, i);
            if (item(this.entries, slot).ref.same(ref)) return slot;
        }
        const next = rowCount(this.entries);
        const proc = new Procedure(this.program, ref, module, editRow(this.modules, module), this.homes, next, this.prefix);
        appendRow(this.entries, move(proc));
        editRow(this.modules, module).procedures.add(position, next);
        return next;
    }

    roots(this: mut<Plan>, program: CheckedProgram, options: NodeESM): void {
        const root = program.root();
        const entries = inputCount(options.exports);
        const selections = inputCount(options.selections);
        if (root.kind() === "Application") {
            if (entries !== 0 || selections !== 0) {
                this.refuse("JS_ROOT", "Application emission uses the selected main entry", null, null);
                return;
            }
            const main = this.require(root.entry());
            this.main = main;
            this.direct(main);
            return;
        }
        if (entries === 0 && selections === 0) {
            this.refuse("JS_ROOT", "Select concrete exported library entries", null, null);
            return;
        }
        this.units.prepare(program, selections !== 0);
        for (let i: uint32 = 0; i < selections; i += 1) {
            const selection = inputAt(options.selections, i);
            if (selection === null || !program.source(selection.root).ok()) {
                this.refuse("JS_ROOT", "Selected module is not a library root", null, null);
                return;
            }
            const unit = this.units.index(program, selection.root);
            if (!this.units.root(unit)) {
                this.refuse("JS_ROOT", "Selected module is not a library root", null, null);
                return;
            }
            this.select(program, unit, selection);
            if (this.diagnostic !== null) return;
        }
        for (let i: uint32 = 0; i < entries; i += 1) {
            const entry = inputAt(options.exports, i);
            if (entry === null || !program.entry(entry).ok()) {
                this.refuse("JS_ROOT", "Entry belongs to another checked program", null, null);
                return;
            }
            const id = this.require(entry);
            const proc = item(this.entries, id);
            const read = program.declaration(proc.declaration);
            const declaration = read.value();
            if (!this.units.root(item(this.modules, proc.module).unit) || !declaration.exported() || declaration.containingDeclaration() !== null) {
                this.rejectEntry("JS_ROOT", "Expected a public function from a selected library root", id);
                return;
            }
            this.direct(id);
        }
    }

    private select(this: mut<Plan>, program: CheckedProgram, unit: uint32, selection: JavaScriptSelection): void {
        const module = this.module(unit);
        const candidates = this.units.candidates(program, unit, selection.name);
        const entries = program.entries();
        let selected: uint32 | null = null;
        for (let i: uint32 = 0; i < rowCount(candidates); i += 1) {
            const position = item(candidates, i);
            const ref = entries.at(position);
            if (selection.entry !== null && !ref.same(selection.entry)) continue;
            if (selected !== null && selected === position) continue;
            if (selected !== null) {
                this.refuse("JS_NAME", concat("Several concrete entries for export ", selection.name), null, null);
                return;
            }
            selected = position;
        }
        if (selected === null) {
            const path = program.source(selection.root).value().key().module();
            this.refuse("JS_ROOT", join4("Missing concrete function export ", selection.name, " in ", path), null, null);
            return;
        }
        const id = this.require(entries.at(selected));
        this.publish(id, module, selection.name);
    }

    private direct(this: mut<Plan>, id: uint32): void {
        const module = item(this.entries, id).module;
        const name = this.program.entry(item(this.entries, id).ref).value().name();
        this.publish(id, module, name);
    }

    private publish(this: mut<Plan>, id: uint32, module: uint32, name: string): void {
        // Dynamic import resolves its promise with the module namespace.
        // A callable then export would be invoked before the caller sees it.
        if (name === "then") {
            this.rejectEntry("JS_NAME", "Export then under a different name for safe dynamic import", id);
            return;
        }
        if (findName(item(this.modules, module).published, name) !== null) {
            this.rejectEntry("JS_NAME", concat("Several selected entries export ", name), id);
            return;
        }
        register(editRow(this.modules, module).published, name);
        appendRow(this.publications, new Publication(module, name, id));
        let proc: mut<Procedure> = editRow(this.entries, id);
        proc.exported = true;
        if (module !== proc.module) proc.linked = true;
        else if (proc.name === name) proc.publishesOwnName = true;
    }

    linkName(proc: Procedure): string {
        if (proc.publishesOwnName || (proc.name !== "then"
            && findName(item(this.modules, proc.module).published, proc.name) === null)) return proc.name;
        return join3(this.prefix, "link", proc.name);
    }

    call(this: mut<Plan>, caller: uint32, ref: EntryRef): string {
        const id = this.require(ref);
        const module = item(this.entries, id).module;
        const owner = item(this.entries, caller).module;
        if (module === owner) return item(this.entries, id).name;
        editRow(this.entries, id).linked = true;
        const name = this.linkName(item(this.entries, id));
        const specifier = concat("./", item(this.modules, module).path);
        return editRow(this.modules, owner).imports.link(specifier, name);
    }

    faultSite(proc: uint32, site: NodeRef, operation: string): string {
        const unit = this.program.source(item(this.entries, proc).source);
        const span = unit.value().node(site).value().span();
        const key = unit.value().key();
        return concat(join5(quote(operation), ", ", quote(key.packageInstance()), ", ", quote(key.module())),
            join4(", ", decimal(span.start()), ", ", decimal(span.end())));
    }

    mutex(this: mut<Plan>, proc: uint32, site: NodeRef, payload: TypeRef, role: MutexOperation, value: string): string {
        const location = role === "acquire" ? this.faultSite(proc, site, "Lock") : "";
        const index = item(this.entries, proc).module;
        let module: mut<OutputModule> = editRow(this.modules, index);
        const output = module.mutexes.operation(this.program, this.unions, module.helpers, module.imports,
            this.options.worker, payload, role, value, location);
        const code = module.mutexes.code;
        const error = module.mutexes.error;
        if (error !== null) this.refuse(code, error, proc, site);
        return output;
    }

    provider(this: mut<Plan>, program: CheckedProgram, options: NodeESM, proc: uint32, use: CheckedUse): string | null {
        const reference = use.declaration();
        const row = program.declaration(reference);
        const declaration = row.value();
        const contract = declaration.external();
        if (contract === null) throw new Error("Missing checked external contract");
        let position: uint32 | null = null;
        for (let i: uint32 = 0; i < inputCount(options.bindings); i += 1) {
            const candidate = inputAt(options.bindings, i);
            if (candidate === null || !reference.same(candidate.declaration)) continue;
            if (position !== null) {
                this.refuse("JS_PROVIDER", concat("Duplicate binding for ", declaration.name()), proc, use.node());
                return null;
            }
            position = i;
        }
        const selected = position === null ? null : inputAt(options.bindings, position);
        if (position === null || selected === null || selected.revision !== contract.revision()) {
            this.refuse("JS_PROVIDER", join4("Expected a binding for ", declaration.name(), " at ", contract.revision()), proc, use.node());
            return null;
        }
        const type = program.type(declaration.declaredType());
        if (locationArguments(type.value()) !== 0 && selected.convention !== "Locations") {
            this.refuse("JS_PROVIDER", concat("Mutable operation requires a Locations binding for ", declaration.name()), proc, use.node());
            return null;
        }
        const evidence = selected.evidence;
        const profile = options.worker ? "NodeWorker" : "Node";
        if (evidence.profile !== profile) {
            this.refuse("JS_PROVIDER", join4("Missing ", profile, " loading evidence for ", declaration.name()), proc, use.node());
            return null;
        }
        if (!evidence.inert || !nonblank(evidence.artifact) || !nonblank(evidence.dependencyClosure) || !nonblank(evidence.importOnlyRun)
            || !nonblank(selected.symbol) || !nonblank(selected.specifier)) {
            this.refuse("JS_PROVIDER", concat("Incomplete Node loading evidence for ", declaration.name()), proc, use.node());
            return null;
        }
        for (let i: uint32 = 0; i < rowCount(this.bindings); i += 1) {
            if (position === item(this.bindings, i)) {
                return this.output(proc).imports.link(selected.specifier, selected.symbol);
            }
        }
        appendRow(this.bindings, position);
        return this.output(proc).imports.link(selected.specifier, selected.symbol);
    }
}

export function input(plan: Plan, proc: Procedure, position: uint32): string {
    const name = item(proc.parameters, position);
    return item(plan.modules, proc.module).shadows(name) ? join3(proc.prefix, "input", decimal(position)) : name;
}
