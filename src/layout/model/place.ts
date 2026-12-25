import type { TypeId } from "@types/rows/type-rows";
import type { BodyRows } from "@core/bodies/body";
import { ArmStep, ElementStep, type Place, type Step, stepType, type Taken } from "@core/storage/place";
import { CallableConstant } from "@core/storage/constant";
import type { Slot } from "@core/storage/slot";
import type { Field } from "@core/storage/layout";
import type { Program } from "@program/rows/program";
import { Id } from "@base/identity/id";
import { Error, is, type uint32 } from "@platform/core";
import { ObjectShape, type Shapes, SliceShape } from "./shape.js";

export function stepAt(rows: BodyRows, place: Place, position: uint32): Step { return rows.steps.at(rows.pool.at(place.steps, position)); }

export function rootType(program: Program, rows: BodyRows, place: Place): TypeId {
    const root = place.root;
    return is<Id<Slot>>(root) ? rows.slots.at(root).type : program.rows.moduleConstants.at(root).type;
}

// The type of the value after this many steps.
export function typeAfter(rows: BodyRows, place: Place, count: uint32, root: TypeId): TypeId {
    return count === 0 ? root : stepType(stepAt(rows, place, count - 1));
}

// The number of steps up to the storage that holds the place. An arm that is not in a field has the storage of the union.
export function storageDepth(rows: BodyRows, shapes: Shapes, place: Place, root: TypeId): uint32 {
    let depth = place.steps.count;
    while (depth !== 0) {
        const step = stepAt(rows, place, depth - 1);
        if (!is<ArmStep>(step) || shapes.encloses(typeAfter(rows, place, depth - 1, root), step.type)) return depth;
        depth -= 1;
    }
    return depth;
}

// Whether the place goes through an element of a slice, so that its expression uses the slice twice.
export function throughSlice(rows: BodyRows, shapes: Shapes, place: Place, root: TypeId): boolean {
    for (let position: uint32 = 0; position < place.steps.count; position += 1) {
        if (is<ElementStep>(stepAt(rows, place, position)) && is<SliceShape>(shapes.at(typeAfter(rows, place, position, root)))) return true;
    }
    return false;
}

// The type of a function value, or of an interface value.
export function takenType(program: Program, rows: BodyRows, value: Taken): TypeId {
    if (is<Id<Slot>>(value)) return rows.slots.at(value).type;
    const constant = program.rows.constants.at(value);
    if (!is<CallableConstant>(constant)) throw new Error("Expected a function");
    return constant.type;
}

export function fieldAt(program: Program, shapes: Shapes, type: TypeId, position: uint32): Id<Field> {
    const shape = shapes.at(type);
    if (!is<ObjectShape>(shape)) throw new Error("Expected a class");
    return program.rows.pool.at(shape.fields, position);
}
