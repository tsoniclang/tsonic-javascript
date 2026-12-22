import { type borrow, type mut, type uint32 } from "./platform/core.js";
import { appendRow, createList, editRow, item, popRow, rowCount, type List } from "./platform/rows.js";

export class Home {
    indirect: boolean;
    dynamic: boolean;
    selector: string | null;
    callers: List<uint32>;
    targets: List<uint32>;

    constructor() {
        this.indirect = false;
        this.dynamic = false;
        this.selector = null;
        this.callers = createList<uint32>();
        this.targets = createList<uint32>();
    }

    // A constant selector can be omitted from the physical arguments.
    include(this: mut<Home>, selector: string | null): boolean {
        if (this.dynamic) return false;
        const prior = this.selector;
        if (selector !== null && prior !== null && prior === selector) return false;
        if (selector === null || this.selector !== null) this.dynamic = true;
        else this.selector = selector;
        return true;
    }
}

export class Homes {
    private rows: List<Home>;

    constructor() {
        this.rows = createList<Home>();
    }

    create(this: mut<Homes>): uint32 {
        const position = rowCount(this.rows);
        appendRow(this.rows, new Home());
        return position;
    }

    at(position: uint32): borrow<Home, this> { return item(this.rows, position); }

    require(this: mut<Homes>, position: uint32): void { editRow(this.rows, position).indirect = true; }

    variable(this: mut<Homes>, position: uint32): uint32 {
        let home: mut<Home> = editRow(this.rows, position);
        home.indirect = true;
        home.dynamic = true;
        return position;
    }

    include(this: mut<Homes>, position: uint32, selector: string | null): void {
        editRow(this.rows, position).include(selector);
    }

    connect(this: mut<Homes>, source: uint32, target: uint32): void {
        appendRow(editRow(this.rows, target).callers, source);
        appendRow(editRow(this.rows, source).targets, target);
    }

    // A whole-value replacement needs the caller's address through every
    // forwarding edge. Field-only mutations may use the direct carrier.
    propagateAddresses(this: mut<Homes>): void {
        let pending = createList<uint32>();
        for (let i: uint32 = 0; i < rowCount(this.rows); i += 1) {
            if (this.at(i).indirect) appendRow(pending, i);
        }
        while (rowCount(pending) !== 0) {
            const current = popRow(pending);
            const count = rowCount(this.at(current).callers);
            for (let i: uint32 = 0; i < count; i += 1) {
                const caller: uint32 = item(this.at(current).callers, i);
                if (this.at(caller).indirect) continue;
                this.require(caller);
                appendRow(pending, caller);
            }
        }
    }

    // Each selector changes from unknown to one constant to varying at most once.
    propagateSelectors(this: mut<Homes>): void {
        let pending = createList<uint32>();
        for (let i: uint32 = 0; i < rowCount(this.rows); i += 1) {
            if (rowCount(this.at(i).targets) !== 0) appendRow(pending, i);
        }
        while (rowCount(pending) !== 0) {
            const current = popRow(pending);
            const dynamic = this.at(current).dynamic;
            const selector = this.at(current).selector;
            if (!dynamic && selector === null) continue;
            const count = rowCount(this.at(current).targets);
            for (let i: uint32 = 0; i < count; i += 1) {
                const target: uint32 = item(this.at(current).targets, i);
                if (!this.at(target).indirect) continue;
                if (editRow(this.rows, target).include(dynamic ? null : selector)) appendRow(pending, target);
            }
        }
    }
}
