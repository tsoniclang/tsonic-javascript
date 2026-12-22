import { IdList } from "@base/id-list";
import type { DeliveryId } from "@core/key";
import type { Program } from "@program/program";
import type { mut, uint32 } from "tsonic/core";
import type { Layout } from "../layout/layout.js";
import { releaseName } from "../layout/view.js";
import type { FieldValue } from "../tree/expression.js";
import { ConstantItem } from "../tree/module.js";
import { object, reference } from "./expression.js";
import type { Link } from "./link.js";
import { releaser } from "./release.js";
import { field, memberName, tableName } from "./view.js";

// The functions of a class behind an interface.
export function writeTable(link: mut<Link>, program: Program, layout: Layout, id: DeliveryId): void {
    const row = program.rows.deliveries.at(id);
    let fields = new IdList<FieldValue>();
    for (let position: uint32 = 0; position < row.functions.count; position += 1) {
        const binding = link.instance(program, program.rows.pool.at(row.functions, position));
        const callee = reference(link.tree, binding);
        const name = memberName(layout, row.seen, position);
        field(link.tree, fields, name, callee);
    }
    const release = releaser(link, program, layout, row.concrete);
    field(link.tree, fields, releaseName, release);
    const value = object(link.tree, fields);
    const binding = link.table(id, tableName(program, id));
    link.item(new ConstantItem(binding, value));
}
