import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { TextIndex } from "@base/text-index";
import { Uint32Vector } from "@base/uint32-vector";
import type { Constant, ConstantId } from "@core/constant";
import type { DeliveryId, DeliveryKey, ExternalId, InstanceId, ModuleConstantId } from "@core/key";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import type { Module } from "@program/boundary";
import type { Program } from "@program/program";
import type { ModuleId } from "@source/project";
import type { TypeId, TypeRow } from "@types/type-rows";
import type { borrow, mut, uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import { runtimeSpecifier } from "../project/files.js";
import type { ImportLink, Links } from "../project/links.js";
import type { RuntimeFunction } from "../runtime/catalog.js";
import { Binding } from "../tree/binding.js";
import { type Expression, FieldValue, ObjectBuild, Reference } from "../tree/expression.js";
import { TextLiteral } from "../tree/literal.js";
import { ConstantItem, Import, type ModuleItem } from "../tree/module.js";
import { Tree } from "../tree/tree.js";

// Bindings for rows of one table, made at the first request.
class Known {
    // By row: one more than the position of its binding, or zero.
    private bindings: Marks;
    // Rows that something refers to and that are not written yet.
    private unwritten: Uint32Vector;

    constructor() {
        this.bindings = new Marks(0);
        this.unwritten = new Uint32Vector(0xffff_ffff);
    }

    at(row: uint32): Id<Binding> | null {
        const known: uint32 = row < this.bindings.count() ? this.bindings.at(row) : 0;
        return known === 0 ? null : new Id<Binding>(known - 1);
    }

    add(this: mut<Known>, row: uint32, binding: Id<Binding>): void {
        this.bindings.grow(row + 1);
        this.bindings.set(row, binding.position + 1);
    }

    // Adds the binding of something that the module has to write.
    request(this: mut<Known>, row: uint32, binding: Id<Binding>): void {
        this.add(row, binding);
        this.unwritten.append(row);
    }

    next(this: mut<Known>): uint32 | null { return this.unwritten.count() === 0 ? null : this.unwritten.pop(); }
}

// One output module while it is written: its tree, and a binding for everything that a body refers to.
export class Link {
    tree: Tree;
    readonly links: borrow<Links, links>;
    private readonly id: ModuleId;
    private readonly module: Module;
    private imports: List<Import>;
    private items: List<ModuleItem>;
    private runtimeNames: TextIndex;
    private runtimeBindings: IdList<Binding>;
    private siteBinding: Id<Binding> | null;
    private instances: Known;
    private constants: Known;
    private externals: Known;
    // What only this module uses: functions for a type, tables of interface values, constants with parts.
    private copies: Known;
    private releases: Known;
    private loads: Known;
    private stores: Known;
    private tables: Known;
    private values: Known;
    // By binding: does the module declare it. Then it is never assigned again.
    private declared: Marks;

    constructor(program: Program, links: Links, file: uint32) {
        this.tree = new Tree();
        this.links = links;
        this.id = links.modules.at(file).module;
        this.module = program.rows.modules.at(links.modules.at(file).module);
        this.imports = createList<Import>();
        this.items = createList<ModuleItem>();
        this.runtimeNames = new TextIndex(0xffff_fff0);
        this.runtimeBindings = new IdList<Binding>();
        this.siteBinding = null;
        this.instances = new Known();
        this.constants = new Known();
        this.externals = new Known();
        this.copies = new Known();
        this.releases = new Known();
        this.loads = new Known();
        this.stores = new Known();
        this.tables = new Known();
        this.values = new Known();
        this.declared = new Marks(0);
    }

    item(this: mut<Link>, item: ModuleItem): void { appendRow(this.items, item); }

    // Whether the module declares the binding.
    declares(binding: Id<Binding>): boolean {
        return binding.position < this.declared.count() && this.declared.at(binding.position) !== 0;
    }

    private declare(this: mut<Link>, name: string): Id<Binding> {
        const binding = this.tree.bindings.add(new Binding(name));
        this.declared.grow(binding.position + 1);
        this.declared.set(binding.position, 1);
        return binding;
    }

    private use(this: mut<Link>, name: string, link: ImportLink | null): Id<Binding> {
        const binding = this.declare(name);
        if (link !== null) appendRow(this.imports, new Import(link.specifier, link.name, binding));
        return binding;
    }

    runtime(this: mut<Link>, needed: RuntimeFunction): Id<Binding> {
        const position = this.runtimeNames.intern(needed.name);
        if (position === null) throw new Error("Too many runtime functions");
        if (position < this.runtimeBindings.count()) return this.runtimeBindings.at(position);
        const binding = this.declare(needed.name);
        this.runtimeBindings.append(binding);
        appendRow(this.imports, new Import(runtimeSpecifier(needed.file), needed.name, binding));
        return binding;
    }

    // The package and the source path, for the failures of the language.
    site(this: mut<Link>): Id<Binding> {
        const known = this.siteBinding;
        if (known !== null) return known;
        const binding = this.declare("site");
        this.siteBinding = binding;
        let fields = new IdList<FieldValue>();
        const packageInstance = this.tree.expressions.add(new TextLiteral(this.module.packageInstance));
        fields.append(this.tree.fields.add(new FieldValue("packageInstance", packageInstance)));
        const source = this.tree.expressions.add(new TextLiteral(this.module.path));
        fields.append(this.tree.fields.add(new FieldValue("source", source)));
        const run = this.tree.fields.run(fields);
        const value: Id<Expression> = this.tree.expressions.add(new ObjectBuild(null, run));
        this.item(new ConstantItem(binding, value));
        return binding;
    }

    // The binding of a function of the program.
    instance(this: mut<Link>, program: Program, id: InstanceId): Id<Binding> {
        const known = this.instances.at(id.position);
        if (known !== null) return known;
        const link = this.links.instance(this.id, id);
        const binding = this.use(program.rows.instances.at(id).name, link);
        this.instances.add(id.position, binding);
        return binding;
    }

    // The binding of a function that a provider implements.
    external(this: mut<Link>, program: Program, id: ExternalId): Id<Binding> {
        const known = this.externals.at(id.position);
        if (known !== null) return known;
        const link = this.links.external(id);
        const binding = this.use(program.rows.externals.at(id).name, link);
        this.externals.add(id.position, binding);
        return binding;
    }

    constantBinding(this: mut<Link>, program: Program, id: ModuleConstantId): Id<Binding> {
        const known = this.constants.at(id.position);
        if (known !== null) return known;
        const link = this.links.constant(this.id, id);
        const binding = this.use(program.rows.moduleConstants.at(id).name, link);
        this.constants.add(id.position, binding);
        return binding;
    }

    // A constant of a module, as an expression that can be used more than once.
    constant(this: mut<Link>, program: Program, id: ModuleConstantId): Id<Expression> {
        const binding = this.constantBinding(program, id);
        return this.tree.expressions.add(new Reference(binding));
    }

    // The function that copies a value of the type. `emit/helper` writes it, and everything below.
    copy(this: mut<Link>, type: TypeId): Id<Binding> {
        const known = this.copies.at(type.position);
        if (known !== null) return known;
        const binding = this.declare("copy");
        this.copies.request(type.position, binding);
        return binding;
    }

    // The function that releases a value of the type.
    release(this: mut<Link>, type: TypeId): Id<Binding> {
        const known = this.releases.at(type.position);
        if (known !== null) return known;
        const binding = this.declare("release");
        this.releases.request(type.position, binding);
        return binding;
    }

    // The function that reads a value of the type from shared memory.
    load(this: mut<Link>, type: TypeId): Id<Binding> {
        const known = this.loads.at(type.position);
        if (known !== null) return known;
        const binding = this.declare("load");
        this.loads.request(type.position, binding);
        return binding;
    }

    store(this: mut<Link>, type: TypeId): Id<Binding> {
        const known = this.stores.at(type.position);
        if (known !== null) return known;
        const binding = this.declare("store");
        this.stores.request(type.position, binding);
        return binding;
    }

    // The functions of a class that is seen through an interface.
    table(this: mut<Link>, id: DeliveryId, name: string): Id<Binding> {
        const known = this.tables.at(id.position);
        if (known !== null) return known;
        const binding = this.declare(name);
        this.tables.request(id.position, binding);
        return binding;
    }

    // An object that all uses of a constant share.
    value(this: mut<Link>, id: ConstantId): Id<Binding> {
        const known = this.values.at(id.position);
        if (known !== null) return known;
        const binding = this.declare("constant");
        this.values.request(id.position, binding);
        return binding;
    }

    // What has to be written next, or null.
    nextRelease(this: mut<Link>): TypeId | null { return rowOf<TypeRow>(this.releases.next()); }
    nextCopy(this: mut<Link>): TypeId | null { return rowOf<TypeRow>(this.copies.next()); }
    nextLoad(this: mut<Link>): TypeId | null { return rowOf<TypeRow>(this.loads.next()); }
    nextStore(this: mut<Link>): TypeId | null { return rowOf<TypeRow>(this.stores.next()); }
    nextTable(this: mut<Link>): DeliveryId | null { return rowOf<DeliveryKey>(this.tables.next()); }
    nextValue(this: mut<Link>): ConstantId | null { return rowOf<Constant>(this.values.next()); }

    // Imports first, then everything else in the order in which it was added.
    finish(this: mut<Link>): void {
        for (let position: uint32 = 0; position < rowCount(this.imports); position += 1) {
            const row = rowAt(this.imports, position);
            this.tree.items.add(row);
        }
        for (let position: uint32 = 0; position < rowCount(this.items); position += 1) {
            const row = rowAt(this.items, position);
            this.tree.items.add(row);
        }
    }
}

function rowOf<Row>(position: uint32 | null): Id<Row> | null { return position === null ? null : new Id<Row>(position); }
