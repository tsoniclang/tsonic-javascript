import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { PairIndex } from "@base/pair-index";
import { Uint32Vector } from "@base/uint32-vector";
import { Release, type ReleaseList, type ReleaseListId, type ReleaseStep } from "@core/release";
import type { Verified } from "@core/verified";
import { is, move, type mut, type uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import type { Releasing } from "../layout/release.js";

const idle: uint32 = 1;
const works: uint32 = 2;
const throws: uint32 = 3;

// The lists of a body without the releases that do nothing in this program. Equal lists have one number, the empty list has
// zero, and the rest of a list has a smaller number than the list.
export class Releases {
    // By step what it does, or zero before that is known.
    private kinds: Marks;
    // By list of the facts the number of what remains of it.
    private numbers: Marks;
    // By number: the first step, the rest, how many steps there are, and whether one of them can throw.
    private steps: IdList<ReleaseStep>;
    private rests: Uint32Vector;
    private counts: Uint32Vector;
    private throwing: Uint32Vector;
    // The lists as a forest, each one below its rest: its place in the order from the top, and the first place after what
    // is below it.
    private places: Marks;
    private limits: Marks;

    constructor(code: Verified, releasing: Releasing) {
        this.kinds = new Marks(code.facts.releases.count());
        this.numbers = new Marks(code.facts.lists.count());
        this.steps = new IdList<ReleaseStep>();
        this.rests = new Uint32Vector(0xffff_ffff);
        this.counts = new Uint32Vector(0xffff_ffff);
        this.throwing = new Uint32Vector(0xffff_ffff);
        this.places = new Marks(0);
        this.limits = new Marks(0);
        this.steps.append(new Id<ReleaseStep>(0));
        this.rests.append(0);
        this.counts.append(0);
        this.throwing.append(0);
        let known = new PairIndex();
        for (let position: uint32 = 0; position < code.facts.lists.count(); position += 1) {
            const list = code.facts.lists.at(new Id<ReleaseList>(position));
            const rest = this.of(list.rest);
            const kind = this.examine(code, releasing, list.step);
            const number = kind === idle ? rest : this.add(known, list.step, rest, kind);
            this.numbers.set(position, number);
        }
        for (let position: uint32 = 0; position < code.facts.releases.count(); position += 1) {
            this.examine(code, releasing, new Id<ReleaseStep>(position));
        }
        this.order();
    }

    // Both lists of an `Either` have their numbers before it.
    private examine(this: mut<Releases>, code: Verified, releasing: Releasing, id: Id<ReleaseStep>): uint32 {
        const known = this.kinds.at(id.position);
        if (known !== 0) return known;
        const step = code.facts.releases.at(id);
        let kind = idle;
        if (is<Release>(step)) {
            if (!step.plain && releasing.has(step.type)) kind = releasing.throws(step.type) ? throws : works;
        } else {
            const first = this.of(step.first);
            const second = this.of(step.second);
            if (first !== 0 || second !== 0) kind = this.throws(first) || this.throws(second) ? throws : works;
        }
        this.kinds.set(id.position, kind);
        return kind;
    }

    private add(this: mut<Releases>, known: mut<PairIndex>, step: Id<ReleaseStep>, rest: uint32, kind: uint32): uint32 {
        const next = this.steps.count();
        const same = known.insert(step.position, rest, next);
        if (same !== null) return same;
        const count = this.counts.at(rest) + 1;
        const late = this.throwing.at(rest);
        this.steps.append(step);
        this.rests.append(rest);
        this.counts.append(count);
        this.throwing.append(kind === throws ? 1 : late);
        return next;
    }

    private order(this: mut<Releases>): void {
        const count = this.steps.count();
        let sizes = new Marks(count);
        for (let list = count; list > 1; list -= 1) {
            const size = sizes.at(list - 1) + 1;
            const rest = this.rests.at(list - 1);
            const before = sizes.at(rest);
            sizes.set(list - 1, size);
            sizes.set(rest, before + size);
        }
        let next = new Marks(count);
        next.set(0, 1);
        this.places.grow(count);
        this.limits.grow(count);
        for (let list: uint32 = 1; list < count; list += 1) {
            const rest = this.rests.at(list);
            const place = next.at(rest);
            const end = place + sizes.at(list);
            next.set(rest, end);
            next.set(list, place + 1);
            this.places.set(list, place);
            this.limits.set(list, end);
        }
    }

    of(list: ReleaseListId | null): uint32 { return list === null ? 0 : this.numbers.at(list.position); }

    // How many lists there are, with the empty one.
    lists(): uint32 { return this.steps.count(); }
    count(list: uint32): uint32 { return this.counts.at(list); }
    first(list: uint32): Id<ReleaseStep> { return this.steps.at(list); }
    rest(list: uint32): uint32 { return this.rests.at(list); }

    // Whether the first list is the end of the other one.
    ends(end: uint32, list: uint32): boolean {
        return end === 0 || (this.places.at(list) >= this.places.at(end) && this.places.at(list) < this.limits.at(end));
    }

    // Whether a release of the list can end with an error.
    throws(list: uint32): boolean { return this.throwing.at(list) !== 0; }
    // Whether the step does something, and whether it can end with an error.
    works(step: Id<ReleaseStep>): boolean { return this.kinds.at(step.position) !== idle; }
    fails(step: Id<ReleaseStep>): boolean { return this.kinds.at(step.position) === throws; }

    // The steps in their order.
    all(list: uint32): IdList<ReleaseStep> {
        let result = new IdList<ReleaseStep>();
        for (let at = list; at !== 0; at = this.rests.at(at)) result.append(this.steps.at(at));
        return move(result);
    }
}
