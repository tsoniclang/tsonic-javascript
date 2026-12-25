import { Id } from "@base/identity/id";
import type { InstanceKey } from "@core/storage/key";
import type { OperationRow } from "@core/operations/operation";
import type { Verified } from "@core/bodies/verified";
import type { Program } from "@program/rows/program";
import type { borrow, uint32 } from "tsonic/core";
import { Plan } from "../../src/emit/slots/plan.js";
import { Source } from "../../src/emit/frame/source.js";
import type { Layout } from "../../src/layout/layout.js";

// How many operations of a function build objects that are written as one literal.
export function literalParts(program: Program, layout: Layout, instance: Id<InstanceKey>): uint32 {
    const row = program.rows.instances.at(instance);
    const code: borrow<Verified> = row.code;
    const plan = new Plan(new Source(program, layout, code, instance.position, row.form));
    let count: uint32 = 0;
    for (let position: uint32 = 0; position < code.body.rows.operations.count(); position += 1) {
        if (plan.homes.literal(new Id<OperationRow>(position))) count += 1;
    }
    return count;
}
