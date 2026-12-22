import { Units } from "./units.js";
import { Homes } from "./homes.js";
import type { MutexOperation } from "./platform/vocabulary.js";
import { Imports } from "./imports.js";
import { item } from "./platform/rows.js";
import { Captures, type Capture } from "./capture.js";
import type { CheckedDeclaration, CheckedEntry, CheckedNode, CheckedProgram, CheckedType, CheckedUse,
    DeclarationRef, EntryRef, ModuleRef, NodeRef, Read, SourceUnit, TypeRef } from "@tsonic/host";
import { JavaScriptDiagnostic, type JavaScriptBinding, type JavaScriptSelection, type NodeESM, type TargetCode } from "./project.js";
import { Mutexes } from "./mutex.js";
import { Releases } from "./release.js";
import { Unions } from "./unions.js";
import { Copies } from "./copy.js";
import { Helpers } from "./numbers.js";
import { bindingName, decimal, identifier } from "./text.js";

export function read<Value>(result: Read<Value>): Value {
    if (!result.ok()) throw new Error("Inconsistent checked reference " + result.issue().code());
    return result.value();
}

export function ungroup(plan: Plan, proc: Procedure, start: NodeRef): CheckedUse {
    let use = plan.use(proc, start);
    while (use.kind() === "Group") use = plan.use(proc, proc.node(use.node()).children().at(0));
    return use;
}

export class OutputModule {
    readonly ref: ModuleRef;
    readonly source: SourceUnit;
    readonly path: string;
    readonly imports: Imports;
    readonly definitions: string[] = [];
    readonly published = new Set<string>();
    readonly procedures = new Map<number, Procedure[]>();
    readonly helpers: Helpers;
    readonly copies: Copies;
    readonly releases = new Releases();
    readonly mutexes = new Mutexes();
    private readonly names = new Set<string>();

    constructor(ref: ModuleRef, source: SourceUnit, position: number, prefix: string) {
        this.imports = new Imports(prefix);
        this.helpers = new Helpers(prefix);
        this.copies = new Copies(prefix);
        this.ref = ref;
        this.source = source;
        this.path = "module" + decimal(position) + ".mjs";
    }

    name(preferred: string, generated: string): string {
        const selected = identifier(preferred) && !this.names.has(preferred) ? preferred : generated;
        this.names.add(selected);
        return selected;
    }

    shadows(name: string): boolean { return this.names.has(name); }

    render(): string {
        const head = this.imports.render();
        const helpers = this.helpers.print();
        return head + (helpers === "" ? "" : helpers + "\n\n") + this.definitions.join("\n\n") + "\n";
    }
}

export class Procedure {
    readonly id: number;
    readonly ref: EntryRef;
    readonly entry: CheckedEntry;
    readonly module: OutputModule;
    readonly declaration: CheckedDeclaration;
    readonly signature: CheckedType;
    readonly name: string;
    readonly prefix: string;
    readonly parameters: string[] = [];
    readonly parameterSites: NodeRef[] = [];
    readonly homes: number[] = [];
    readonly result: number;
    readonly receiverHome: number;
    readonly environments = new Captures();
    private readonly loans = new Map<number, number>();
    readonly constructorBody: boolean;
    readonly receiver: boolean;
    readonly boxed: NodeRef[] = [];
    readonly boxedParameters = new Set<number>();
    exported = false;
    linked = false;
    publishesOwnName = false;

    linkName(): string {
        if (this.publishesOwnName || !this.module.published.has(this.name)) return this.name;
        return this.prefix + "link" + this.name;
    }

    constructor(plan: Plan, ref: EntryRef, entry: CheckedEntry, declaration: CheckedDeclaration,
        module: OutputModule, slot: number) {
        this.ref = ref;
        this.id = slot;
        this.prefix = plan.prefix;
        this.result = plan.homes.create();
        this.receiverHome = plan.homes.create();
        this.entry = entry;
        this.declaration = declaration;
        this.module = module;
        this.signature = plan.type(this.entry.callableType());
        const definition = this.node(this.entry.functionNode());
        this.constructorBody = definition.kind() === "Constructor";
        this.receiver = this.entry.containingType() !== null && !this.constructorBody
            && plan.use(this, this.entry.functionNode()).kind() !== "StaticMethod";
        const owner = this.declaration.containingDeclaration();
        const wanted = this.constructorBody && owner !== null ? plan.declaration(owner).name() : this.entry.name();
        const generated = plan.prefix + "function" + decimal(slot);
        this.name = this.module.name(bindingName(wanted, plan.prefix, slot), generated);
        const children = definition.children();
        for (let position = 0; position < children.count(); position += 1) {
            const child = this.node(children.at(position));
            if (child.kind() !== "Parameter") continue;
            const name = this.node(child.children().at(0)).name();
            this.homes.push(plan.homes.create());
            this.parameterSites.push(children.at(position));
            this.parameters.push(bindingName(name, plan.prefix + "arg", this.parameters.length));
        }
        if (this.parameters.length !== this.signature.parameterCount()) throw new Error("Crossed parameter positions");
    }

    node(site: NodeRef): CheckedNode { return read(this.module.source.node(site)); }

    environment(arrow: NodeRef): number | null { return this.environments.environment(arrow); }

    captured(plan: Plan, scope: number | null, site: NodeRef): Capture | null {
        if (scope === null) return null;
        const slot = this.environments.find(plan.program, this.module.source, this.entry.context(), scope, site);
        return slot === null ? null : this.environments.at(slot);
    }

    loan(plan: Plan, site: NodeRef): number {
        const position = this.node(site).span().start();
        let home = this.loans.get(position);
        if (home === undefined) {
            home = plan.homes.create();
            this.loans.set(position, home);
        }
        return home;
    }

    box(site: NodeRef): void {
        if (!this.isBoxed(site)) this.boxed.push(site);
    }

    isBoxed(site: NodeRef): boolean {
        for (const other of this.boxed) if (other.same(site)) return true;
        return false;
    }
}

class Publication {
    readonly module: OutputModule;
    readonly name: string;
    readonly proc: Procedure;

    constructor(module: OutputModule, name: string, proc: Procedure) {
        this.module = module;
        this.name = name;
        this.proc = proc;
    }
}

export class Plan {
    readonly homes = new Homes();
    readonly publications: Publication[] = [];
    readonly program: CheckedProgram;
    readonly unions = new Unions();
    readonly options: NodeESM;
    readonly modules: OutputModule[] = [];
    private readonly units: Units;
    readonly entries: Procedure[] = [];
    readonly bindings: JavaScriptBinding[] = [];
    private readonly slots: DeclarationRef[] = [];
    private readonly fields: DeclarationRef[] = [];
    private readonly grants: number[] = [];
    readonly prefix: string;
    diagnostic: JavaScriptDiagnostic | null = null;
    main: Procedure | null = null;

    constructor(program: CheckedProgram, options: NodeESM) {
        this.program = program;
        this.options = options;
        this.units = new Units(program);
        this.prefix = this.units.prefix;
    }

    refuse(code: TargetCode, message: string, proc: Procedure | null, site: NodeRef | null): void {
        if (this.diagnostic !== null) return;
        const span = proc === null || site === null ? null : proc.node(site).span();
        this.diagnostic = new JavaScriptDiagnostic(code, message, site, span);
    }

    use(proc: Procedure, site: NodeRef): CheckedUse { return read(this.program.use(site, proc.entry.context())); }
    declaration(ref: DeclarationRef): CheckedDeclaration { return read(this.program.declaration(ref)); }
    type(ref: TypeRef): CheckedType { return read(this.program.type(ref)); }

    grant(field: DeclarationRef): number {
        const prior = this.fields.findIndex(known => known.same(field));
        if (prior >= 0) return item(this.grants, prior);
        const grant = this.homes.create();
        this.fields.push(field);
        this.grants.push(grant);
        return grant;
    }

    slot(ref: DeclarationRef): string {
        const prior = this.slots.findIndex(known => known.same(ref));
        if (prior >= 0) return "m" + decimal(prior);
        this.slots.push(ref);
        return "m" + decimal(this.slots.length - 1);
    }

    private module(index: number): OutputModule {
        const prior = this.units.output(index);
        if (prior !== null) return item(this.modules, prior);
        const ref = this.program.modules().at(index);
        const position = this.modules.length;
        const next = new OutputModule(ref, this.program.source(ref).value(), position, this.prefix);
        this.units.install(index, position);
        this.modules.push(next);
        return next;
    }

    require(ref: EntryRef): Procedure {
        const entry = read(this.program.entry(ref));
        const declaration = this.declaration(entry.declaration());
        const unit = this.units.index(this.program, declaration.module());
        const module = this.module(unit);
        const position = module.source.node(entry.functionNode()).value().span().start();
        const bucket = module.procedures.get(position);
        // Concrete specializations share one source site. Only the checked
        // reference identifies the selected executable entry.
        if (bucket !== undefined) {
            for (const known of bucket) if (known.ref.same(ref)) return known;
        }
        const proc = new Procedure(this, ref, entry, declaration, module, this.entries.length);
        if (bucket === undefined) module.procedures.set(position, [proc]);
        else bucket.push(proc);
        this.entries.push(proc);
        return proc;
    }

    roots(): void {
        const root = this.program.root();
        if (root.kind() === "Application") {
            if (this.options.exports.length !== 0 || this.options.selections.length !== 0) {
                this.refuse("JS_ROOT", "Application emission uses the selected main entry", null, null);
                return;
            }
            this.main = this.require(root.entry());
            this.publish(this.main);
            return;
        }
        if (this.options.exports.length === 0 && this.options.selections.length === 0) {
            this.refuse("JS_ROOT", "Select concrete exported library entries", null, null);
            return;
        }
        this.units.prepare(this.program, this.options.selections.length !== 0);
        for (const selection of this.options.selections) {
            const unit = this.program.source(selection.root).ok() ? this.units.index(this.program, selection.root) : null;
            if (unit === null || !this.units.root(unit)) {
                this.refuse("JS_ROOT", "Selected module is not a library root", null, null);
                return;
            }
            this.select(unit, selection);
            if (this.diagnostic !== null) return;
        }
        for (const entry of this.options.exports) {
            if (!this.program.entry(entry).ok()) {
                this.refuse("JS_ROOT", "Entry belongs to another checked program", null, null);
                return;
            }
            const proc = this.require(entry);
            if (!this.units.root(this.units.index(this.program, proc.module.ref)) || !proc.declaration.exported() || proc.declaration.containingDeclaration() !== null) {
                this.refuse("JS_ROOT", "Expected a public function from a selected library root", proc, proc.entry.functionNode());
                return;
            }
            this.publish(proc);
        }
    }

    private select(unit: number, selection: JavaScriptSelection): void {
        const module = this.module(unit);
        const candidates = this.units.candidates(this.program, unit, selection.name);
        const entries = this.program.entries();
        let selected: EntryRef | null = null;
        for (const position of candidates) {
            const ref = entries.at(position);
            if (selection.entry !== null && !ref.same(selection.entry)) continue;
            if (selected !== null && selected.same(ref)) continue;
            if (selected !== null) {
                this.refuse("JS_NAME", "Several concrete entries for export " + selection.name, null, null);
                return;
            }
            selected = ref;
        }
        if (selected === null) {
            this.refuse("JS_ROOT", "Missing concrete function export " + selection.name + " in " + module.source.key().module(), null, null);
            return;
        }
        this.publish(this.require(selected), module, selection.name);
    }

    private publish(proc: Procedure, module = proc.module, name = proc.entry.name()): void {
        if (module.published.has(name)) {
            this.refuse("JS_NAME", "Several selected entries export " + name, proc, proc.entry.functionNode());
            return;
        }
        module.published.add(name);
        this.publications.push(new Publication(module, name, proc));
        proc.exported = true;
        if (module !== proc.module) proc.linked = true;
        else if (proc.name === name) proc.publishesOwnName = true;
    }

    call(caller: Procedure, ref: EntryRef): string {
        const callee = this.require(ref);
        if (callee.module === caller.module) return callee.name;
        callee.linked = true;
        return caller.module.imports.link("./" + callee.module.path, callee.linkName());
    }

    mutex(proc: Procedure, site: NodeRef, payload: TypeRef, role: MutexOperation, value: string): string {
        const module = proc.module;
        const output = module.mutexes.operation(this.program, this.unions, module.helpers, module.imports,
            this.options.worker, payload, role, value);
        if (module.mutexes.error !== null) this.refuse(module.mutexes.code, module.mutexes.error, proc, site);
        return output;
    }

    provider(proc: Procedure, use: CheckedUse): string | null {
        const reference = use.declaration();
        const declaration = this.declaration(reference);
        const contract = declaration.external();
        if (contract === null) throw new Error("Missing checked external contract");
        let selected: JavaScriptBinding | null = null;
        for (const candidate of this.options.bindings) {
            if (!reference.same(candidate.declaration)) continue;
            if (selected !== null) {
                this.refuse("JS_PROVIDER", "Duplicate binding for " + declaration.name(), proc, use.node());
                return null;
            }
            selected = candidate;
        }
        if (selected === null || selected.revision !== contract.revision()) {
            this.refuse("JS_PROVIDER", "Expected a binding for " + declaration.name() + " at " + contract.revision(), proc, use.node());
            return null;
        }
        const signature = this.type(declaration.declaredType());
        let mutable = signature.resultAccess() === "Mut";
        for (let i = 0; i < signature.parameterCount(); i += 1) {
            if (signature.parameterAccess(i) === "MutArgument") mutable = true;
        }
        if (mutable && selected.convention !== "Locations") {
            this.refuse("JS_PROVIDER", "Mutable operation requires a Locations binding for " + declaration.name(), proc, use.node());
            return null;
        }
        const evidence = selected.evidence;
        const profile = this.options.worker ? "NodeWorker" : "Node";
        if (evidence.profile !== profile) {
            this.refuse("JS_PROVIDER", "Missing " + profile + " loading evidence for " + declaration.name(), proc, use.node());
            return null;
        }
        if (!evidence.inert || !evidence.artifact.trim() || !evidence.dependencyClosure.trim() || !evidence.importOnlyRun.trim()
            || !selected.symbol.trim() || !selected.specifier.trim()) {
            this.refuse("JS_PROVIDER", "Incomplete Node loading evidence for " + declaration.name(), proc, use.node());
            return null;
        }
        if (!this.bindings.includes(selected)) this.bindings.push(selected);
        return proc.module.imports.link(selected.specifier, selected.symbol);
    }
}

export function input(proc: Procedure, position: number): string {
    const name = item(proc.parameters, position);
    return proc.module.shadows(name) ? proc.prefix + "input" + decimal(position) : name;
}
