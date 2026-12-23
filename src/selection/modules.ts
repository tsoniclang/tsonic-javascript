import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { type Uint32Vector, zeros } from "@base/uint32-vector";
import type { InstanceKey, ModuleConstantKey } from "@core/key";
import { appendRow, createList, editRow, type List, rowAt, rowCount } from "@platform/list";
import type { Program } from "@program/program";
import type { ModuleId, ModuleKey } from "@source/project";
import { type borrow, move, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { concat, decimal } from "../platform/format.js";
import type { Publication } from "./exports.js";
import type { Reach } from "./reach.js";

// An output file and what is defined in it, in the order of the program.
export class OutputModule {
    readonly module: ModuleId;
    readonly path: string;
    functions: IdList<InstanceKey>;
    constants: IdList<ModuleConstantKey>;

    constructor(module: ModuleId, position: uint32) {
        this.module = module;
        this.path = concat(concat("module", decimal(position)), ".mjs");
        this.functions = new IdList<InstanceKey>();
        this.constants = new IdList<ModuleConstantKey>();
    }
}

// The modules of the program that become a file, in their order.
export class OutputModules {
    private rows: List<OutputModule>;
    // By module: the position of its file plus one.
    private positions: Uint32Vector;

    constructor(program: Program, publications: List<Publication>, reach: Reach) {
        const count = program.rows.modules.count();
        this.rows = createList<OutputModule>();
        this.positions = zeros(count);
        const needed = neededModules(program, publications, reach);
        for (let position: uint32 = 0; position < count; position += 1) {
            if (needed.at(position) === 0) continue;
            const file = rowCount(this.rows);
            appendRow(this.rows, new OutputModule(new Id<ModuleKey>(position), file));
            this.positions.replace(position, file + 1);
        }
        for (let position: uint32 = 0; position < reach.instances.count(); position += 1) {
            if (reach.instances.at(position) === 0) continue;
            const id = new Id<InstanceKey>(position);
            const file = this.position(program.rows.instances.at(id).module);
            editRow(this.rows, file).functions.append(id);
        }
        for (let position: uint32 = 0; position < reach.constants.count(); position += 1) {
            if (reach.constants.at(position) === 0) continue;
            const id = new Id<ModuleConstantKey>(position);
            const file = this.position(program.rows.moduleConstants.at(id).module);
            editRow(this.rows, file).constants.append(id);
        }
    }

    count(): uint32 { return rowCount(this.rows); }
    at(file: uint32): borrow<OutputModule, this> { return rowAt(this.rows, file); }

    position(module: ModuleId): uint32 {
        const position = this.positions.at(module.position);
        if (position === 0) throw new Error("A module without output");
        return position - 1;
    }

    path(module: ModuleId): string { return this.at(this.position(module)).path; }
}

function neededModules(program: Program, publications: List<Publication>, reach: Reach): Uint32Vector {
    let needed = zeros(program.rows.modules.count());
    for (let position: uint32 = 0; position < rowCount(publications); position += 1) {
        needed.replace(rowAt(publications, position).module.position, 1);
    }
    for (let position: uint32 = 0; position < reach.instances.count(); position += 1) {
        if (reach.instances.at(position) === 0) continue;
        needed.replace(program.rows.instances.at(new Id<InstanceKey>(position)).module.position, 1);
    }
    for (let position: uint32 = 0; position < reach.constants.count(); position += 1) {
        if (reach.constants.at(position) === 0) continue;
        needed.replace(program.rows.moduleConstants.at(new Id<ModuleConstantKey>(position)).module.position, 1);
    }
    return move(needed);
}
