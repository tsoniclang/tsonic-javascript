import type { TypeId } from "@types/type-rows";
import type { BodyRows } from "@core/body";
import { ArmStep, ElementStep, FieldStep, type Place, type Step, TargetStep } from "@core/place";
import type { Field } from "@program/layout";
import type { Program } from "@program/program";
import type { Id } from "@base/id";
import { is, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { ClassShape, type Shapes } from "./shape.js";

export function stepAt(rows: BodyRows, place: Place, position: uint32): Step { return rows.steps.at(rows.pool.at(place.steps, position)); }

export function stepType(step: Step): TypeId {
    if (is<FieldStep>(step)) return step.type;
    if (is<ElementStep>(step)) return step.type;
    if (is<ArmStep>(step)) return step.type;
    return is<TargetStep>(step) ? step.type : step.type;
}

// The type of the value after this many steps.
export function typeAfter(rows: BodyRows, place: Place, count: uint32, rootType: TypeId): TypeId {
    return count === 0 ? rootType : stepType(stepAt(rows, place, count - 1));
}

// The number of steps up to the storage that holds the place. An arm of an untagged union has the storage of the union.
export function storageDepth(rows: BodyRows, shapes: Shapes, place: Place, rootType: TypeId): uint32 {
    let depth = place.steps.count;
    while (depth !== 0) {
        const step = stepAt(rows, place, depth - 1);
        if (!is<ArmStep>(step) || shapes.tagged(typeAfter(rows, place, depth - 1, rootType))) return depth;
        depth -= 1;
    }
    return depth;
}

export function fieldAt(program: Program, shapes: Shapes, type: TypeId, position: uint32): Id<Field> {
    const shape = shapes.at(type);
    if (!is<ClassShape>(shape)) throw new Error("Expected a class");
    return program.rows.pool.at(shape.layout.fields, position);
}
