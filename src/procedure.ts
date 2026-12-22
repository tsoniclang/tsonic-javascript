import type { CheckedDeclaration, CheckedEntry, CheckedNode, CheckedProgram, CheckedType, EntryRef, NodeRef, Read, SourceUnit } from "@tsonic/host";
import { type borrow, Error, type mut, type origins, type uint32 } from "./platform/core.js";
import { createNames, findName, type Names } from "./platform/names.js";
import { appendRow, createList, item, rowCount, type List } from "./platform/rows.js";
import { Captures, type Capture } from "./capture.js";
import type { Homes } from "./homes.js";
import { Imports } from "./imports.js";
import { Helpers } from "./numbers.js";
import { Copies } from "./copy.js";
import { Mutexes } from "./mutex.js";
import { Releases } from "./release.js";
import { Groups, register } from "./units.js";
import { bindingName, concat, decimal, identifier, join, join3, join4 } from "./text.js";

export class OutputModule {
    readonly unit: uint32;
    readonly path: string;
    imports: Imports;
    definitions: List<string>;
    published: Names;
    procedures: Groups<uint32>;
    helpers: Helpers;
    copies: Copies;
    releases: Releases;
    mutexes: Mutexes;
    private names: Names;

    constructor(unit: uint32, position: uint32, prefix: string) {
        this.unit = unit;
        this.path = join3("module", decimal(position), ".mjs");
        this.imports = new Imports(prefix);
        this.definitions = createList<string>();
        this.published = createNames();
        this.procedures = new Groups<uint32>();
        this.helpers = new Helpers(prefix);
        this.copies = new Copies(prefix);
        this.releases = new Releases();
        this.mutexes = new Mutexes();
        this.names = createNames();
    }

    name(this: mut<OutputModule>, preferred: string, generated: string): string {
        const selected = identifier(preferred) && !this.shadows(preferred) ? preferred : generated;
        register(this.names, selected);
        return selected;
    }

    shadows(name: string): boolean { return findName(this.names, name) !== null; }

    render(): string {
        const helpers = this.helpers.print();
        return join4(this.imports.render(), helpers === "" ? "" : concat(helpers, "\n\n"), join(this.definitions, "\n\n"), "\n");
    }
}

export class Procedure {
    readonly id: uint32;
    readonly ref: origins<EntryRef, EntryRef>;
    readonly entry: origins<Read<CheckedEntry>, CheckedProgram>;
    readonly declaration: origins<Read<CheckedDeclaration>, CheckedProgram>;
    readonly signature: origins<Read<CheckedType>, CheckedProgram>;
    readonly source: origins<Read<SourceUnit>, CheckedProgram>;
    readonly module: uint32;
    readonly name: string;
    readonly prefix: string;
    parameters: List<string>;
    parameterSites: List<NodeRef>;
    homes: List<uint32>;
    readonly result: uint32;
    readonly receiverHome: uint32;
    environments: Captures;
    private loans: Names;
    private localHomes: List<uint32>;
    readonly constructorBody: boolean;
    readonly receiver: boolean;
    private boxed: List<NodeRef>;
    private boxedParameters: Names;
    exported: boolean;
    linked: boolean;
    publishesOwnName: boolean;

    constructor(CheckedProgram: CheckedProgram, EntryRef: EntryRef, module: uint32, output: mut<OutputModule>,
        slots: mut<Homes>, slot: uint32, prefix: string) {
        this.ref = EntryRef;
        this.id = slot;
        this.prefix = prefix;
        this.module = module;
        this.result = slots.create();
        this.receiverHome = slots.create();
        this.entry = CheckedProgram.entry(EntryRef);
        this.declaration = CheckedProgram.declaration(this.entry.value().declaration());
        this.signature = CheckedProgram.type(this.entry.value().callableType());
        this.source = CheckedProgram.source(this.declaration.value().module());
        this.environments = new Captures();
        this.loans = createNames();
        this.localHomes = createList<uint32>();
        this.boxed = createList<NodeRef>();
        this.boxedParameters = createNames();
        this.exported = false;
        this.linked = false;
        this.publishesOwnName = false;
        this.homes = createList<uint32>();
        this.parameterSites = createList<NodeRef>();
        this.parameters = createList<string>();
        const entry = this.entry.value();
        const row = this.source.value().node(entry.functionNode());
        const definition = row.value();
        this.constructorBody = definition.kind() === "Constructor";
        this.receiver = entry.containingType() !== null && !this.constructorBody
            && CheckedProgram.use(entry.functionNode(), entry.context()).value().kind() !== "StaticMethod";
        const owner = this.declaration.value().containingDeclaration();
        const wanted = this.constructorBody && owner !== null ? CheckedProgram.declaration(owner).value().name() : entry.name();
        const generated = join3(prefix, "function", decimal(slot));
        this.name = output.name(bindingName(wanted, prefix, slot), generated);
        const children = definition.children();
        for (let i: uint32 = 0; i < children.count(); i += 1) {
            const child = this.source.value().node(children.at(i));
            if (child.value().kind() !== "Parameter") continue;
            const name = this.source.value().node(child.value().children().at(0)).value().name();
            appendRow(this.homes, slots.create());
            appendRow(this.parameterSites, children.at(i));
            const parameter = bindingName(name, concat(prefix, "arg"), rowCount(this.parameters));
            appendRow(this.parameters, parameter);
        }
        if (rowCount(this.parameters) !== this.signature.value().parameterCount()) throw new Error("Crossed parameter positions");
    }

    node(site: NodeRef): origins<Read<CheckedNode>, this> { return this.source.value().node(site); }

    environment(arrow: NodeRef): uint32 | null { return this.environments.environment(arrow); }

    captured(program: CheckedProgram, scope: uint32 | null, site: NodeRef): borrow<Capture | null, this> {
        if (scope === null) return null;
        const slot = this.environments.find(program, this.source.value(), this.entry.value().context(), scope, site);
        return slot === null ? null : this.environments.at(slot);
    }

    loan(this: mut<Procedure>, slots: mut<Homes>, site: NodeRef): uint32 {
        const position = this.node(site).value().span().start();
        const slot = register(this.loans, decimal(position));
        if (slot === rowCount(this.localHomes)) appendRow(this.localHomes, slots.create());
        return item(this.localHomes, slot);
    }

    box(this: mut<Procedure>, site: NodeRef): void {
        if (!this.isBoxed(site)) appendRow(this.boxed, site);
    }

    boxParameter(this: mut<Procedure>, index: uint32): void { register(this.boxedParameters, decimal(index)); }

    boxedParameter(index: uint32): boolean { return findName(this.boxedParameters, decimal(index)) !== null; }

    isBoxed(site: NodeRef): boolean {
        for (let i: uint32 = 0; i < rowCount(this.boxed); i += 1) {
            if (item(this.boxed, i).same(site)) return true;
        }
        return false;
    }
}
