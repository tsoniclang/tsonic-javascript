import type { Program } from "@program/program";
import { move } from "tsonic/core";
import { Bodies } from "./bodies.js";
import { FixedTypes } from "./fixed.js";
import { Loans } from "./loan.js";
import { SharedMemory } from "./memory.js";
import { Releasing } from "./release.js";
import { Shapes } from "./shape.js";
import { Tags } from "./union.js";
import { Views } from "./view.js";

// How a program is represented in JavaScript. It is computed once, before any body is emitted.
export class Layout {
    readonly bodies: Bodies;
    readonly shapes: Shapes;
    readonly tags: Tags;
    readonly fixed: FixedTypes;
    readonly releasing: Releasing;
    readonly loans: Loans;
    readonly views: Views;
    readonly memory: SharedMemory;

    constructor(program: Program) {
        const bodies = new Bodies(program);
        const shapes = new Shapes(program);
        this.tags = new Tags(program, shapes);
        this.fixed = new FixedTypes(program, shapes, bodies);
        this.releasing = new Releasing(program, shapes, bodies);
        this.loans = new Loans(program, shapes, bodies);
        this.views = new Views(program);
        this.memory = new SharedMemory(program, shapes);
        this.bodies = move(bodies);
        this.shapes = move(shapes);
    }
}
