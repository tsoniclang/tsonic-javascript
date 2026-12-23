import { Id } from "@base/id";
import type { InstanceId, InstanceKey, ModuleConstantId } from "@core/key";
import type { Verified } from "@core/verified";
import { rowAt, rowCount } from "@platform/list";
import type { Program } from "@program/program";
import { type borrow, is, move, type mut, type uint32 } from "@platform/core";
import type { Layout } from "../layout/layout.js";
import type { RuntimeFiles } from "../runtime/files.js";
import { codeLimit, JavaScriptDiagnostic, siteOf } from "../selection/diagnostic.js";
import type { ExportLink, Links } from "../selection/links.js";
import type { OutputModule } from "../selection/modules.js";
import { ConstantItem, Export, FunctionItem, Reexport } from "../tree/module.js";
import { Tree } from "../tree/tree.js";
import { writeBody } from "./body.js";
import { newConstant } from "./constant.js";
import { tooDeep } from "./depth.js";
import { Frame } from "./frame.js";
import { writeHelpers } from "./helper.js";
import { Link } from "./link.js";
import { Plan } from "./plan.js";
import { Source } from "./source.js";

function limited(program: Program, layout: Layout, module: OutputModule): JavaScriptDiagnostic | null {
    for (let position: uint32 = 0; position < module.functions.count(); position += 1) {
        const origin = tooDeep(program, layout.bodies, module.functions.at(position));
        if (origin !== null) return new JavaScriptDiagnostic(codeLimit, "Statements are nested too deep", siteOf(program, origin));
    }
    return null;
}

function writeFunction(link: mut<Link>, program: Program, layout: Layout, id: InstanceId): void {
    const code: borrow<Verified> = program.rows.instances.at(id).code;
    link.begin(program.rows.instances.at(id).origin);
    const source = new Source(program, layout, code, layout.bodies.instance(id), program.rows.instances.at(id).form);
    const plan = new Plan(source);
    let frame = new Frame(link, code.body.rows.slots.count());
    const written = writeBody(frame, source, plan);
    const binding = link.instance(program, id);
    link.item(new FunctionItem(binding, written.form, written.routine));
}

function writeGlobal(link: mut<Link>, program: Program, layout: Layout, id: ModuleConstantId): void {
    const row = program.rows.moduleConstants.at(id);
    link.begin(row.origin);
    const value = newConstant(link, program, layout, row.value);
    const binding = link.constantBinding(program, id);
    link.item(new ConstantItem(binding, value));
}

// A function of another module is exported again.
function writeExport(link: mut<Link>, program: Program, module: OutputModule, row: ExportLink): void {
    const target = row.target;
    if (!is<Id<InstanceKey>>(target)) {
        const constant = link.constantBinding(program, target);
        link.item(new Export(constant, row.name));
        return;
    }
    const other = link.links.instance(module.module, target);
    if (other !== null) {
        link.item(new Reexport(other.specifier, other.name, row.name));
        return;
    }
    const binding = link.instance(program, target);
    link.item(new Export(binding, row.name));
}

// Writes the output module at this position of `links.modules`, and adds the runtime files that it uses.
export function emitModule(program: Program, layout: Layout, links: Links, file: uint32, runtime: mut<RuntimeFiles>): Tree | JavaScriptDiagnostic {
    const module: borrow<OutputModule> = links.modules.at(file);
    const deep = limited(program, layout, module);
    if (deep !== null) return deep;
    let link = new Link(program, links, file);
    for (let position: uint32 = 0; position < module.functions.count(); position += 1) {
        writeFunction(link, program, layout, module.functions.at(position));
    }
    for (let position: uint32 = 0; position < module.constants.count(); position += 1) {
        writeGlobal(link, program, layout, module.constants.at(position));
    }
    const exports = links.exports(file);
    for (let position: uint32 = 0; position < rowCount(exports); position += 1) writeExport(link, program, module, rowAt(exports, position));
    writeHelpers(link, program, layout);
    const refused = link.refusal(program);
    if (refused !== null) return refused;
    link.needs(runtime);
    link.finish();
    const empty = new Tree();
    const tree = move(link.tree);
    link.tree = move(empty);
    return move(tree);
}
