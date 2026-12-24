import type { Program } from "@program/program";
import { move } from "@platform/core";
import { BodyList } from "@program/body-list";
import { FixedTypes } from "./fixed.js";
import { Loans } from "./loan.js";
import { SharedMemory } from "./memory.js";
import { Releasing } from "./release.js";
import { Shapes } from "./shape.js";
import { Threads } from "./thread.js";
import { Tags } from "./union.js";
import { Views } from "./view.js";

// How a program is represented in JavaScript. It is computed once, before any body is emitted.
export class Layout {
    readonly bodies: BodyList;
    readonly shapes: Shapes;
    readonly tags: Tags;
    readonly fixed: FixedTypes;
    readonly releasing: Releasing;
    readonly loans: Loans;
    readonly views: Views;
    readonly memory: SharedMemory;
    readonly threads: Threads;

    // `worker`: the output runs in a worker, so other threads can exist.
    constructor(program: Program, worker: boolean) {
        const bodies = new BodyList(program);
        const shapes = new Shapes(program);
        this.tags = new Tags(program, shapes);
        this.fixed = new FixedTypes(program, shapes, bodies);
        this.releasing = new Releasing(program, shapes, bodies);
        this.loans = new Loans(program, shapes, bodies);
        this.views = new Views(program);
        this.memory = new SharedMemory(program, shapes);
        this.threads = new Threads(program, shapes, worker);
        this.bodies = move(bodies);
        this.shapes = move(shapes);
    }
}
