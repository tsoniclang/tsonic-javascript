import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { TextIndex } from "@base/text-index";
import { concat } from "../platform/format.js";
import type { InstanceId, ModuleConstantId } from "@core/key";
import type { TypeId, TypeRow } from "@types/type-rows";
import type { Module } from "@program/boundary";
import type { Program } from "@program/program";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import type { mut, uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { Marks } from "../layout/graph.js";
import type { RuntimeFunction } from "../runtime/catalog.js";
import { Binding } from "../tree/binding.js";
import { type Expression, FieldValue, ObjectBuild, Reference } from "../tree/expression.js";
import { TextLiteral } from "../tree/literal.js";
import { ConstantItem, Import, type ModuleItem } from "../tree/module.js";
import { Tree } from "../tree/tree.js";

// One output module while it is written: its tree, and a binding for everything that a body refers to.
export class Link {
    tree: Tree;
    private readonly module: Module;
    // The folder of the runtime files as this module names it.
    private readonly runtimeFolder: string;
    private imports: List<Import>;
    private items: List<ModuleItem>;
    private runtimeNames: TextIndex;
    private runtimeBindings: IdList<Binding>;
    private siteBinding: Id<Binding> | null;
    // One more than the position of a binding, or zero.
    private instances: Marks;
    private constants: Marks;
    private copies: Marks;
    // Types whose copy function is not written yet.
    private uncopied: IdList<TypeRow>;
    private releases: Marks;
    private unreleased: IdList<TypeRow>;

    constructor(module: Module, runtimeFolder: string) {
        this.tree = new Tree();
        this.module = module;
        this.runtimeFolder = runtimeFolder;
        this.imports = createList<Import>();
        this.items = createList<ModuleItem>();
        this.runtimeNames = new TextIndex(0xffff_fff0);
        this.runtimeBindings = new IdList<Binding>();
        this.siteBinding = null;
        this.instances = new Marks(0);
        this.constants = new Marks(0);
        this.copies = new Marks(0);
        this.uncopied = new IdList<TypeRow>();
        this.releases = new Marks(0);
        this.unreleased = new IdList<TypeRow>();
    }

    item(this: mut<Link>, item: ModuleItem): void { appendRow(this.items, item); }

    runtime(this: mut<Link>, needed: RuntimeFunction): Id<Binding> {
        const position = this.runtimeNames.intern(needed.name);
        if (position === null) throw new Error("Too many runtime functions");
        if (position < this.runtimeBindings.count()) return this.runtimeBindings.at(position);
        const binding = this.tree.bindings.add(new Binding(needed.name));
        this.runtimeBindings.append(binding);
        appendRow(this.imports, new Import(concat(this.runtimeFolder, needed.file.name), needed.name, binding));
        return binding;
    }

    // The package and the source path, for the failures of the language.
    site(this: mut<Link>): Id<Binding> {
        const known = this.siteBinding;
        if (known !== null) return known;
        const binding = this.tree.bindings.add(new Binding("site"));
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
        this.instances.grow(program.rows.instances.count());
        const known = this.instances.at(id.position);
        if (known !== 0) return new Id<Binding>(known - 1);
        const name = program.rows.instances.at(id).name;
        const binding = this.tree.bindings.add(new Binding(name));
        this.instances.set(id.position, binding.position + 1);
        return binding;
    }

    // The binding of the function that copies a value of the type. `emit/helper` writes the function.
    copy(this: mut<Link>, type: TypeId): Id<Binding> {
        this.copies.grow(type.position + 1);
        const known = this.copies.at(type.position);
        if (known !== 0) return new Id<Binding>(known - 1);
        const binding = this.tree.bindings.add(new Binding("copy"));
        this.copies.set(type.position, binding.position + 1);
        this.uncopied.append(type);
        return binding;
    }

    // The binding of the function that releases a value of the type. `emit/release` writes the function.
    release(this: mut<Link>, type: TypeId): Id<Binding> {
        this.releases.grow(type.position + 1);
        const known = this.releases.at(type.position);
        if (known !== 0) return new Id<Binding>(known - 1);
        const binding = this.tree.bindings.add(new Binding("release"));
        this.releases.set(type.position, binding.position + 1);
        this.unreleased.append(type);
        return binding;
    }

    nextRelease(this: mut<Link>): TypeId | null { return this.unreleased.count() === 0 ? null : this.unreleased.pop(); }

    // A type whose copy function has to be written next, or null.
    nextCopy(this: mut<Link>): TypeId | null { return this.uncopied.count() === 0 ? null : this.uncopied.pop(); }

    // A constant of a module, as an expression that can be used more than once.
    constant(this: mut<Link>, program: Program, id: ModuleConstantId): Id<Expression> {
        this.constants.grow(program.rows.moduleConstants.count());
        let known = this.constants.at(id.position);
        if (known === 0) {
            const name = program.rows.moduleConstants.at(id).name;
            known = this.tree.bindings.add(new Binding(name)).position + 1;
            this.constants.set(id.position, known);
        }
        return this.tree.expressions.add(new Reference(new Id<Binding>(known - 1)));
    }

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
