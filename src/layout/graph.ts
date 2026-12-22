import { Uint32Vector } from "@base/uint32-vector";
import type { mut, uint32 } from "tsonic/core";

// One number for each position, zero at first.
export class Marks {
    private values: Uint32Vector;

    constructor(count: uint32) {
        this.values = new Uint32Vector(0xffff_ffff);
        this.values.reserve(count);
        this.grow(count);
    }

    count(): uint32 { return this.values.count(); }
    at(position: uint32): uint32 { return this.values.at(position); }
    set(this: mut<Marks>, position: uint32, value: uint32): void { this.values.replace(position, value); }

    grow(this: mut<Marks>, count: uint32): void {
        while (this.values.count() < count) this.values.append(0);
    }
}

// Edges between numbered nodes. A mark spreads along them until nothing changes.
export class Graph {
    private heads: Uint32Vector;
    private targets: Uint32Vector;
    private rest: Uint32Vector;

    constructor(count: uint32) {
        this.heads = new Uint32Vector(0xffff_ffff);
        this.targets = new Uint32Vector(0xffff_ffff);
        this.rest = new Uint32Vector(0xffff_ffff);
        this.heads.reserve(count);
        for (let node: uint32 = 0; node < count; node += 1) this.heads.append(0);
    }

    count(): uint32 { return this.heads.count(); }

    connect(this: mut<Graph>, from: uint32, to: uint32): void {
        const prior = this.heads.at(from);
        this.targets.append(to);
        this.rest.append(prior);
        const edge = this.targets.count();
        this.heads.replace(from, edge);
    }

    // The first edge of a node, and the edge after another one. Zero is the end.
    first(node: uint32): uint32 { return this.heads.at(node); }
    next(edge: uint32): uint32 { return this.rest.at(edge - 1); }
    target(edge: uint32): uint32 { return this.targets.at(edge - 1); }

    // Marks everything that can be reached from what is marked already.
    spread(marks: mut<Marks>): void {
        let pending = new Uint32Vector(0xffff_ffff);
        for (let node: uint32 = 0; node < this.count(); node += 1) if (marks.at(node) !== 0) pending.append(node);
        while (pending.count() !== 0) {
            const node = pending.pop();
            for (let edge = this.first(node); edge !== 0; edge = this.next(edge)) {
                const reached = this.target(edge);
                if (marks.at(reached) !== 0) continue;
                marks.set(reached, 1);
                pending.append(reached);
            }
        }
    }
}
