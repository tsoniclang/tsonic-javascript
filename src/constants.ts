import type { CheckedProgram, CheckedUse, NodeRef, TypeRef } from "@tsonic/host";
import type { Procedure } from "./procedure.js";
import type { uint32 } from "./platform/core.js";
import { scalar } from "./copy.js";

// A readonly parameter alone can still escape. Restrict sharing to direct
// predicates whose entire body compares two scalar fields. Neither base
// can be returned, passed on, captured, or observed by a provider.
function projection(program: CheckedProgram, proc: Procedure, site: NodeRef): boolean {
    const row = program.use(site, proc.context);
    if (!row.ok()) return false;
    const use = row.value();
    if (use.kind() !== "FieldRead" && use.kind() !== "FieldCopy") return false;
    if (use.fieldAccess() !== "Value" || !scalar(program, use.type())) return false;
    const unit = program.source(proc.source);
    const field = unit.value().node(site);
    const base = program.use(field.value().children().at(0), proc.context);
    if (!base.ok()) return false;
    const kind = base.value().kind();
    return kind === "Receiver" || kind === "ParameterRead";
}

function predicate(program: CheckedProgram, proc: Procedure): boolean {
    const entry = program.entry(proc.ref);
    const unit = program.source(proc.source);
    const body = unit.value().node(entry.value().body());
    if (body.value().kind() !== "Block" || body.value().children().count() !== 1) return false;
    const statement = body.value().children().at(0);
    const action = program.use(statement, proc.context);
    if (!action.ok() || action.value().kind() !== "Return") return false;
    const result = unit.value().node(statement);
    if (result.value().children().count() !== 1) return false;
    const site = result.value().children().at(0);
    const comparison = program.use(site, proc.context);
    if (!comparison.ok()) return false;
    const kind = comparison.value().kind();
    if (kind !== "Equal" && kind !== "NotEqual") return false;
    const expression = unit.value().node(site);
    const operands = expression.value().children();
    return operands.count() === 2 && projection(program, proc, operands.at(0)) && projection(program, proc, operands.at(1));
}

export function shareConstant(program: CheckedProgram, proc: Procedure, use: CheckedUse, expected: TypeRef): boolean {
    if (use.kind() !== "ConstantRead" || !use.type().same(expected) || use.interfaceDelivery() !== null) return false;
    const constant = use.constant();
    if (constant.kind() !== "Nominal" || !constant.type().same(expected)) return false;
    const row = program.type(expected);
    const layout = row.value();
    if (layout.kind() !== "Nominal" || layout.nominalCapability() !== "ImplicitlyCopyable"
        || layout.dropHook() !== null || layout.requiresFinish() || layout.fieldCount() !== constant.count()) return false;
    for (let i: uint32 = 0; i < layout.fieldCount(); i += 1) {
        const field = program.declaration(layout.fieldAt(i));
        const type = layout.fieldType(i);
        if (type === null || !scalar(program, type) || !field.value().isReadonlyField()
            || field.value().fieldAccess() !== "Value") return false;
    }
    return predicate(program, proc);
}
