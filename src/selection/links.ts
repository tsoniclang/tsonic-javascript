import { Id } from "@base/id";
import type { ExternalId, InstanceId, InstanceKey, ModuleConstantId, ModuleConstantKey } from "@core/key";
import { appendRow, createList, editRow, type List, replaceRow, rowAt, rowCount } from "@platform/list";
import type { Program } from "@program/program";
import type { ModuleId } from "@source/project";
import { type borrow, type ImplicitlyCopyable, move, type mut, type owned, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { concat, decimal } from "../platform/format.js";
import type { Bindings } from "./bindings.js";
import { callable, ExportedNames, type Publication } from "./exports.js";
import type { OutputModules } from "./modules.js";
import type { Reach } from "./reach.js";

// What an import statement needs.
export class ImportLink implements ImplicitlyCopyable {
    readonly specifier: string;
    readonly name: string;

    constructor(specifier: string, name: string) {
        this.specifier = specifier;
        this.name = name;
    }
}

// Something that a module exports. A function of another module is exported again.
export class ExportLink implements ImplicitlyCopyable {
    readonly target: InstanceId | ModuleConstantId;
    readonly name: string;

    constructor(target: InstanceId | ModuleConstantId, name: string) {
        this.target = target;
        this.name = name;
    }
}

// The module that defines something, and the name under which other modules import it.
class Home implements ImplicitlyCopyable {
    readonly module: ModuleId;
    readonly name: string | null;

    constructor(module: ModuleId, name: string | null) {
        this.module = module;
        this.name = name;
    }
}

function instanceAt(position: uint32): InstanceId { return new Id<InstanceKey>(position); }
function constantAt(position: uint32): ModuleConstantId { return new Id<ModuleConstantKey>(position); }

// How the output modules refer to each other. All names are fixed before the first module is written.
export class Links {
    readonly modules: OutputModules;
    readonly bindings: Bindings;
    private instances: List<Home>;
    private constants: List<Home>;
    // By output module.
    private exported: List<List<ExportLink>>;
    private names: ExportedNames;

    constructor(program: Program, publications: List<Publication>, reach: Reach, modules: owned<OutputModules>,
        bindings: owned<Bindings>) {
        this.modules = move(modules);
        this.bindings = move(bindings);
        this.instances = createList<Home>();
        this.constants = createList<Home>();
        this.exported = createList<List<ExportLink>>();
        this.names = new ExportedNames();
        const files = this.modules.count();
        for (let file: uint32 = 0; file < files; file += 1) appendRow(this.exported, createList<ExportLink>());
        for (let position: uint32 = 0; position < program.rows.instances.count(); position += 1) {
            appendRow(this.instances, new Home(program.rows.instances.at(instanceAt(position)).module, null));
        }
        for (let position: uint32 = 0; position < program.rows.moduleConstants.count(); position += 1) {
            appendRow(this.constants, new Home(program.rows.moduleConstants.at(constantAt(position)).module, null));
        }
        for (let position: uint32 = 0; position < rowCount(publications); position += 1) this.publish(rowAt(publications, position));
        this.linkInstances(program, reach);
        this.linkConstants(program, reach);
    }

    // The names for the caller come first. Other modules use them too.
    private publish(this: mut<Links>, row: Publication): void {
        this.names.take(row.module, row.name);
        this.add(row.module, new ExportLink(row.instance, row.name));
        const home = rowAt(this.instances, row.instance.position);
        if (home.name !== null || !home.module.same(row.module)) return;
        const module = home.module;
        replaceRow(this.instances, row.instance.position, new Home(module, row.name));
    }

    private linkInstances(this: mut<Links>, program: Program, reach: Reach): void {
        for (let position: uint32 = 0; position < reach.linkedInstances.count(); position += 1) {
            const home = rowAt(this.instances, position);
            if (reach.linkedInstances.at(position) === 0 || home.name !== null) continue;
            const module = home.module;
            const id = instanceAt(position);
            const name = this.free(module, program.rows.instances.at(id).name);
            this.add(module, new ExportLink(id, name));
            replaceRow(this.instances, position, new Home(module, name));
        }
    }

    private linkConstants(this: mut<Links>, program: Program, reach: Reach): void {
        for (let position: uint32 = 0; position < reach.linkedConstants.count(); position += 1) {
            if (reach.linkedConstants.at(position) === 0) continue;
            const id = constantAt(position);
            const module = rowAt(this.constants, position).module;
            const name = this.free(module, program.rows.moduleConstants.at(id).name);
            this.add(module, new ExportLink(id, name));
            replaceRow(this.constants, position, new Home(module, name));
        }
    }

    private add(this: mut<Links>, module: ModuleId, row: ExportLink): void {
        const file = this.modules.position(module);
        appendRow(editRow(this.exported, file), row);
    }

    // The wanted name, with a number if the module exports something else under it.
    private free(this: mut<Links>, module: ModuleId, wanted: string): string {
        if (!callable(wanted) && this.names.take(module, wanted)) return wanted;
        const stem = concat(wanted, "_");
        let number: uint32 = 1;
        let name = concat(stem, decimal(number));
        while (!this.names.take(module, name)) {
            number += 1;
            name = concat(stem, decimal(number));
        }
        return name;
    }

    // Null if the function is defined in the module itself.
    instance(from: ModuleId, id: InstanceId): ImportLink | null { return this.find(from, rowAt(this.instances, id.position)); }

    // Null if the constant is defined in the module itself.
    constant(from: ModuleId, id: ModuleConstantId): ImportLink | null { return this.find(from, rowAt(this.constants, id.position)); }

    external(id: ExternalId): ImportLink {
        const target = this.bindings.at(id);
        return new ImportLink(target.specifier, target.symbol);
    }

    private find(from: ModuleId, home: Home): ImportLink | null {
        if (home.module.same(from)) return null;
        const name = home.name;
        if (name === null) throw new Error("A reference to another module that was not found before");
        return new ImportLink(concat("./", this.modules.path(home.module)), name);
    }

    // What an output module exports: the names for the caller, then those for other modules.
    exports(file: uint32): borrow<List<ExportLink>, this> { return rowAt(this.exported, file); }
}
