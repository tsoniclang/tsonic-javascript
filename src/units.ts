import type { CheckedProgram, DeclarationRef, ModuleKey, ModuleRef, NodeRef, SourceUnit, TypeRef } from "@tsonic/host";
import { Error, move, type borrow, type mut, type ImplicitlyCopyable, type uint32 } from "./platform/core.js";
import { appendRow, createList, editRow, item, rowCount, type List } from "./platform/rows.js";
import { createNames, findName, internName, type Names } from "./platform/names.js";
import { findUnits, startsAt } from "./platform/characters.js";
import { concat, decimal, join3, quote, slice } from "./text.js";

export function internType(rows: mut<List<TypeRef>>, ref: TypeRef): uint32 {
    const next = rowCount(rows);
    for (let i: uint32 = 0; i < next; i += 1) {
        if (item(rows, i).same(ref)) return i;
    }
    appendRow(rows, ref);
    return next;
}

export function register(names: mut<Names>, key: string): uint32 {
    const position = internName(names, key);
    if (position === null) throw new Error("Exhausted target names");
    return position;
}

export class Groups<Value extends ImplicitlyCopyable> {
    private keys: Names;
    private groups: List<List<Value>>;

    constructor() {
        this.keys = createNames();
        this.groups = createList<List<Value>>();
    }

    add(this: mut<Groups<Value>>, key: string, value: Value): void {
        const slot = register(this.keys, key);
        if (slot === rowCount(this.groups)) appendRow(this.groups, createList<Value>());
        appendRow(editRow(this.groups, slot), value);
    }

    count(key: string): uint32 {
        const group = findName(this.keys, key);
        return group === null ? 0 : rowCount(item(this.groups, group));
    }

    at(key: string, index: uint32): borrow<Value, this> {
        const group = findName(this.keys, key);
        if (group === null) throw new Error("Missing checked group");
        return item(item(this.groups, group), index);
    }
}

function moduleName(key: ModuleKey): string {
    return concat(quote(key.packageInstance()), key.module());
}

function location(source: SourceUnit, site: NodeRef): string {
    return decimal(source.node(site).value().span().start());
}

class Unit {
    direct: Groups<uint32>;
    functions: Groups<uint32>;
    exposed: Groups<DeclarationRef>;
    indexed: boolean;
    libraryRoot: boolean;
    output: uint32 | null;

    constructor() {
        this.direct = new Groups<uint32>();
        this.functions = new Groups<uint32>();
        this.exposed = new Groups<DeclarationRef>();
        this.indexed = false;
        this.libraryRoot = false;
        this.output = null;
    }

    links(this: mut<Unit>, program: CheckedProgram, source: SourceUnit): void {
        if (this.indexed) return;
        const root = source.node(source.root());
        const items = root.value().children();
        for (let i: uint32 = 0; i < items.count(); i += 1) {
            const row = source.node(items.at(i));
            if (row.value().kind() !== "ExportList") continue;
            const links = row.value().children();
            for (let j: uint32 = 0; j < links.count(); j += 1) {
                const ref = links.at(j);
                const link = source.node(ref);
                if (link.value().kind() !== "Link") continue;
                const names = link.value().children();
                const alias = source.node(names.at(names.count() - 1)).value().name();
                const target = program.link(ref);
                for (let k: uint32 = 0; k < target.value().valueCount(); k += 1) {
                    this.exposed.add(alias, target.value().valueAt(k));
                }
            }
        }
        this.indexed = true;
    }
}

// A re-export can refer to an input unit that never needs a runtime module.
// Positions here address only public ranges and this emission's own tables.
export class Units {
    private names: Names;
    private rows: List<Unit>;
    readonly prefix: string;

    constructor(program: CheckedProgram) {
        this.names = createNames();
        this.rows = createList<Unit>();
        const modules = program.modules();
        let reserved = createNames();
        for (let index: uint32 = 0; index < modules.count(); index += 1) {
            const unit = program.source(modules.at(index));
            if (register(this.names, moduleName(unit.value().key())) !== index) throw new Error("Duplicate checked module");
            appendRow(this.rows, new Unit());
            const nodes = unit.value().nodes();
            for (let i: uint32 = 0; i < nodes.count(); i += 1) {
                const row = unit.value().node(nodes.at(i));
                const node = row.value();
                if (node.kind() !== "BindingName" && node.kind() !== "ReceiverName") continue;
                const name = node.name();
                if (!startsAt(name, 0, "$")) continue;
                register(reserved, "$");
                const separator = findUnits(name, "_", 0);
                if (separator !== null) register(reserved, slice(name, 0, separator + 1));
            }
        }
        let prefix = "$";
        for (let n: uint32 = 0; findName(reserved, prefix) !== null; n += 1) prefix = join3("$", decimal(n), "_");
        this.prefix = prefix;
    }

    index(program: CheckedProgram, ref: ModuleRef): uint32 {
        const key = program.source(ref).value().key();
        const index = findName(this.names, moduleName(key));
        if (index === null || !program.modules().at(index).same(ref)) throw new Error("Missing checked module");
        return index;
    }

    output(index: uint32): uint32 | null { return item(this.rows, index).output; }
    install(this: mut<Units>, index: uint32, position: uint32): void { editRow(this.rows, index).output = position; }
    root(index: uint32): boolean { return item(this.rows, index).libraryRoot; }

    prepare(this: mut<Units>, program: CheckedProgram, selections: boolean): void {
        const root = program.root();
        for (let i: uint32 = 0; i < root.libraryCount(); i += 1) {
            const index = this.index(program, root.libraryModule(i));
            editRow(this.rows, index).libraryRoot = true;
        }
        if (!selections) return;
        const entries = program.entries();
        for (let i: uint32 = 0; i < entries.count(); i += 1) {
            const result = program.entry(entries.at(i));
            const entry = result.value();
            const declaration = program.declaration(entry.declaration());
            if (declaration.value().containingDeclaration() !== null) continue;
            const module = declaration.value().module();
            const index = this.index(program, module);
            const source = program.source(module);
            let unit: mut<Unit> = editRow(this.rows, index);
            unit.functions.add(location(source.value(), entry.functionNode()), i);
            if (declaration.value().exported()) unit.direct.add(entry.name(), i);
        }
    }

    candidates(this: mut<Units>, program: CheckedProgram, index: uint32, name: string): List<uint32> {
        const source = program.source(program.modules().at(index));
        editRow(this.rows, index).links(program, source.value());
        const unit = item(this.rows, index);
        let result = createList<uint32>();
        const entries = program.entries();
        const count = unit.direct.count(name);
        for (let i: uint32 = 0; i < count; i += 1) appendRow(result, unit.direct.at(name, i));
        const groups = unit.exposed.count(name);
        for (let i: uint32 = 0; i < groups; i += 1) {
            const target = unit.exposed.at(name, i);
            const declaration = program.declaration(target);
            const module = declaration.value().module();
            const owner = item(this.rows, this.index(program, module));
            const key = location(program.source(module).value(), declaration.value().definition());
            const candidates = owner.functions.count(key);
            for (let k: uint32 = 0; k < candidates; k += 1) {
                const position = owner.functions.at(key, k);
                if (program.entry(entries.at(position)).value().declaration().same(target)) appendRow(result, position);
            }
        }
        return move(result);
    }
}
