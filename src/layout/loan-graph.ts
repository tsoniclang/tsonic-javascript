import { Graph } from "@base/graph";
import { Uint32Vector, zeros } from "@base/uint32-vector";
import type { mut, uint32 } from "@platform/core";
import { joinKeys, keyUnknown } from "./key.js";

// Where loans for change go, and what each node needs because of it.
export class LoanGraph {
    private forward: Graph;
    private backward: Graph;
    // Captures and temporaries. A closure writes a captured variable itself, without an address.
    private captures: Uint32Vector;
    private temporaries: Uint32Vector;
    // Loans that only name a place. A write through them goes to the place.
    private places: Uint32Vector;
    // Captures, temporaries and names of a place whose place is assigned as a whole.
    assigned: Uint32Vector;
    needs: Uint32Vector;
    keys: Uint32Vector;

    constructor(count: uint32) {
        this.forward = new Graph(count);
        this.backward = new Graph(count);
        this.captures = zeros(count);
        this.temporaries = zeros(count);
        this.places = zeros(count);
        this.assigned = zeros(count);
        this.needs = zeros(count);
        this.keys = zeros(count);
    }

    capture(this: mut<LoanGraph>, node: uint32): void { this.captures.replace(node, 1); }
    temporary(this: mut<LoanGraph>, node: uint32): void { this.temporaries.replace(node, 1); }
    place(this: mut<LoanGraph>, node: uint32): void { this.places.replace(node, 1); }
    need(this: mut<LoanGraph>, node: uint32): void { this.needs.replace(node, 1); }

    // The loan in `from` is passed on to `to`.
    flow(this: mut<LoanGraph>, from: uint32, to: uint32): void {
        this.forward.connect(from, to);
        this.backward.connect(to, from);
    }

    // Both have the same convention.
    unify(this: mut<LoanGraph>, left: uint32, right: uint32): void {
        this.flow(left, right);
        this.flow(right, left);
    }

    // The whole referent of the loan in this node is replaced.
    replace(this: mut<LoanGraph>, node: uint32): void {
        if (this.captures.at(node) !== 0 || this.places.at(node) !== 0) this.assigned.replace(node, 1);
        else this.needs.replace(node, 1);
    }

    key(this: mut<LoanGraph>, node: uint32, key: uint32): void {
        const joined = joinKeys(this.keys.at(node), key);
        this.keys.replace(node, joined);
    }

    solve(this: mut<LoanGraph>): void {
        this.assign();
        this.backward.spread(this.needs);
        this.spreadKeys();
    }

    // Follows a loan that stands for its place to where it comes from. A loan that a slot holds needs an address there.
    private assign(this: mut<LoanGraph>): void {
        let pending = new Uint32Vector(0xffff_ffff);
        for (let node: uint32 = 0; node < this.assigned.count(); node += 1) if (this.assigned.at(node) !== 0) pending.append(node);
        while (pending.count() !== 0) {
            const node = pending.pop();
            const captured = this.captures.at(node) !== 0;
            for (let edge = this.backward.first(node); edge !== 0; edge = this.backward.next(edge)) {
                const source = this.backward.target(edge);
                const direct = this.captures.at(source) !== 0 || (captured && this.temporaries.at(source) !== 0);
                if (!direct) this.needs.replace(source, 1);
                else if (this.assigned.at(source) === 0) {
                    this.assigned.replace(source, 1);
                    pending.append(source);
                }
            }
        }
    }

    // A node changes at most twice: to one constant, and to a key that varies.
    private spreadKeys(this: mut<LoanGraph>): void {
        let pending = new Uint32Vector(0xffff_ffff);
        for (let node: uint32 = 0; node < this.keys.count(); node += 1) if (this.keys.at(node) !== keyUnknown) pending.append(node);
        while (pending.count() !== 0) {
            const node = pending.pop();
            const key = this.keys.at(node);
            for (let edge = this.forward.first(node); edge !== 0; edge = this.forward.next(edge)) {
                const reached = this.forward.target(edge);
                const prior = this.keys.at(reached);
                const joined = joinKeys(prior, key);
                if (joined === prior) continue;
                this.keys.replace(reached, joined);
                pending.append(reached);
            }
        }
    }
}
