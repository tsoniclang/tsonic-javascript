import { IdList } from "@base/identity/list";
import type { Widen } from "@core/operations/build";
import type { TypeId } from "@types/rows/type-rows";
import type { Program } from "@program/rows/program";
import { Error, is, type mut, type uint32 } from "@platform/core";
import type { Layout } from "../../layout/layout.js";
import { formNull, formObject, UnionShape } from "../../layout/model/shape.js";
import { Choice, FieldValue } from "../../tree/expression.js";
import { keywordNull } from "../../tree/literal.js";
import { operatorAnd, operatorEqual, operatorNotEqual, operatorTypeof } from "../../tree/operator.js";
import type { Tree } from "../../tree/tree.js";
import { binary, type ExpressionId, integer, member, object, text, unary } from "../frame/expression.js";

export function present(tree: mut<Tree>, value: ExpressionId): ExpressionId {
    const nothing = tree.expressions.add(keywordNull);
    return binary(tree, operatorNotEqual, value, nothing);
}

// Whether the arm is active. The value can be used more than once.
export function active(tree: mut<Tree>, layout: Layout, union: TypeId, value: ExpressionId, arm: TypeId): ExpressionId {
    const form = layout.shapes.form(arm);
    if (form.same(formNull)) {
        const nothing = tree.expressions.add(keywordNull);
        return binary(tree, operatorEqual, value, nothing);
    }
    const shape = layout.shapes.at(union);
    if (!is<UnionShape>(shape)) throw new Error("Expected a union");
    const absent = shape.nullable;
    if (shape.tagged) {
        const tag = member(tree, value, "tag");
        const wanted = integer(tree, layout.tags.at(arm));
        const same = binary(tree, operatorEqual, tag, wanted);
        if (!absent) return same;
        const there = present(tree, value);
        return binary(tree, operatorAnd, there, same);
    }
    if (absent && shape.count === 2) return present(tree, value);
    const kind = unary(tree, operatorTypeof, value);
    const wanted = text(tree, form.label);
    const same = binary(tree, operatorEqual, kind, wanted);
    // `typeof null` is "object" as well.
    if (!absent || !form.same(formObject)) return same;
    const there = present(tree, value);
    return binary(tree, operatorAnd, there, same);
}

// Whether `active` uses the value more than once.
export function testsTwice(layout: Layout, union: TypeId, arm: TypeId): boolean {
    const shape = layout.shapes.at(union);
    const form = layout.shapes.form(arm);
    if (!is<UnionShape>(shape) || !shape.nullable || form.same(formNull)) return false;
    return shape.tagged || (shape.count !== 2 && form.same(formObject));
}

// A value of one arm in a union with tags.
function tagged(tree: mut<Tree>, arm: uint32, value: ExpressionId): ExpressionId {
    let fields = new IdList<FieldValue>();
    const number = integer(tree, arm);
    fields.append(tree.fields.add(new FieldValue("tag", number)));
    fields.append(tree.fields.add(new FieldValue("value", value)));
    return object(tree, fields);
}

// Whether `widen` uses the value more than once.
export function widensByArm(layout: Layout, operation: Widen): boolean {
    const from = layout.shapes.at(operation.from);
    if (!is<UnionShape>(from) || from.tagged === layout.shapes.tagged(operation.to)) return false;
    return !from.tagged || (from.nullable && layout.shapes.nullable(operation.to));
}

// The value of a tagged union without its tag. The union is used twice if it can be absent.
export function untagged(tree: mut<Tree>, value: ExpressionId, nullable: boolean): ExpressionId {
    const inside = member(tree, value, "value");
    if (!nullable) return inside;
    const there = present(tree, value);
    const nothing = tree.expressions.add(keywordNull);
    return tree.expressions.add(new Choice(there, inside, nothing));
}

function contains(program: Program, type: TypeId, arm: TypeId): boolean {
    for (let position: uint32 = 0; position < program.types.alternativeCount(type); position += 1) {
        if (program.types.alternative(type, position).same(arm)) return true;
    }
    return false;
}

function widenArm(tree: mut<Tree>, layout: Layout, arm: TypeId, value: ExpressionId): ExpressionId {
    return layout.shapes.form(arm).same(formNull) ? value : tagged(tree, layout.tags.at(arm), value);
}

// A value of one arm as a value of the union.
export function inUnion(tree: mut<Tree>, layout: Layout, union: TypeId, arm: TypeId, value: ExpressionId): ExpressionId {
    if (!layout.shapes.tagged(union)) return value;
    if (!layout.shapes.form(arm).same(formNull) && layout.tags.at(arm) === 0) throw new Error("The type is not an arm of a union");
    return widenArm(tree, layout, arm, value);
}

export function widen(tree: mut<Tree>, program: Program, layout: Layout, operation: Widen, value: ExpressionId): ExpressionId {
    const from = layout.shapes.tagged(operation.from);
    if (from === layout.shapes.tagged(operation.to)) return value;
    if (from) return untagged(tree, value, widensByArm(layout, operation));
    if (!widensByArm(layout, operation)) return widenArm(tree, layout, operation.from, value);
    let result: ExpressionId | null = null;
    for (let position = program.types.alternativeCount(operation.from); position > 0; position -= 1) {
        const arm = program.types.alternative(operation.from, position - 1);
        if (!contains(program, operation.to, arm)) continue;
        const yes = widenArm(tree, layout, arm, value);
        if (result === null) {
            result = yes;
            continue;
        }
        const test = active(tree, layout, operation.from, value, arm);
        result = tree.expressions.add(new Choice(test, yes, result));
    }
    if (result === null) throw new Error("The unions have no arm in common");
    return result;
}
