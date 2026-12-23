import type { ImplicitlyCopyable } from "@platform/core";
import type { Binding } from "./binding.js";
import type { Block } from "./block.js";
import type { Run } from "./run.js";

class RoutineForm implements ImplicitlyCopyable {
    readonly star: boolean;

    constructor(star: boolean) { this.star = star; }
}

export type { RoutineForm };

export const plainRoutine = new RoutineForm(false);
export const generatorRoutine = new RoutineForm(true);

// Parameters and body of a function. A generator cannot be an arrow.
export class Routine implements ImplicitlyCopyable {
    readonly parameters: Run<Binding>;
    readonly body: Block;

    constructor(parameters: Run<Binding>, body: Block) {
        this.parameters = parameters;
        this.body = body;
    }
}
