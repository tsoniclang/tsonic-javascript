import { Id } from "@base/id";
import type { InstanceKey } from "@core/key";
import type { OperationRow } from "@core/operation";
import type { Verified } from "@core/verified";
import { rowAt, rowCount } from "@platform/list";
import type { Program } from "@program/program";
import { type borrow, is, type uint32 } from "tsonic/core";
import { writeBody } from "../../src/emit/body.js";
import { newConstant } from "../../src/emit/constant.js";
import { Exits } from "../../src/emit/exits.js";
import { Frame } from "../../src/emit/frame.js";
import { writeHelpers } from "../../src/emit/helper.js";
import { Homes } from "../../src/emit/homes.js";
import { Link } from "../../src/emit/link.js";
import { Outline } from "../../src/emit/outline.js";
import { Regions } from "../../src/emit/regions.js";
import { Source } from "../../src/emit/source.js";
import type { Layout } from "../../src/layout/layout.js";
import { printModule } from "../../src/printer/module.js";
import { JavaScriptFile } from "../../src/project/files.js";
import type { Links } from "../../src/project/links.js";
import { ConstantItem, Export, FunctionItem } from "../../src/tree/module.js";
import { plainRoutine } from "../../src/tree/routine.js";

// The text of one output module.
export function moduleText(program: Program, layout: Layout, links: Links, file: uint32): JavaScriptFile {
    let link = new Link(program, links, file);
    const module = links.modules.at(file);
    for (let position: uint32 = 0; position < module.functions.count(); position += 1) {
        const id = module.functions.at(position);
        const code: borrow<Verified> = program.rows.instances.at(id).code;
        const source = new Source(program, layout, code, id.position);
        let frame = new Frame(link, code.body.rows.slots.count());
        const routine = writeBody(frame, source);
        const binding = link.instance(program, id);
        link.item(new FunctionItem(binding, plainRoutine, routine));
    }
    for (let position: uint32 = 0; position < module.constants.count(); position += 1) {
        const id = module.constants.at(position);
        const value = newConstant(link, program, layout, program.rows.moduleConstants.at(id).value);
        const binding = link.constantBinding(program, id);
        link.item(new ConstantItem(binding, value));
    }
    const exports = links.exports(file);
    for (let position: uint32 = 0; position < rowCount(exports); position += 1) {
        const row = rowAt(exports, position);
        const target = row.target;
        const binding = is<Id<InstanceKey>>(target) ? link.instance(program, target) : link.constantBinding(program, target);
        link.item(new Export(binding, row.name));
    }
    writeHelpers(link, program, layout);
    link.finish();
    return new JavaScriptFile(module.path, printModule(link.tree));
}

// How many operations of a function build objects that are written as one literal.
export function literalParts(program: Program, layout: Layout, instance: Id<InstanceKey>): uint32 {
    const code: borrow<Verified> = program.rows.instances.at(instance).code;
    const outline = new Outline(code.body);
    const exits = new Exits(code, layout.releasing, outline);
    const regions = new Regions(code, outline, exits);
    const homes = new Homes(code, layout, outline, exits, regions);
    let count: uint32 = 0;
    for (let position: uint32 = 0; position < code.body.rows.operations.count(); position += 1) {
        if (homes.literal(new Id<OperationRow>(position))) count += 1;
    }
    return count;
}
