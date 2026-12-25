import type { Id } from "@base/identity/id";
import { IdList } from "@base/identity/list";
import { PairIndex } from "@base/identity/pair-index";
import { Uint32Vector } from "@base/identity/uint32-vector";
import type { mut, uint32 } from "@platform/core";
import { Finalized, Protect, type Statement, Tail } from "../../tree/statement.js";
import type { Tree } from "../../tree/tree.js";
import type { Flags } from "./flags.js";
import type { Frame } from "../frame/frame.js";
import { releaseStep } from "./release.js";
import type { Source } from "../frame/source.js";

// The lists of releases of one body as statements. Exits with the same releases at their end share the rows.
export class Tails {
    // From the number of a list and one more than the position of its successor in `rows`, or zero, to its own position.
    private known: PairIndex;
    private rows: IdList<Statement>;

    constructor() {
        this.known = new PairIndex();
        this.rows = new IdList<Statement>();
    }

    at(row: uint32): Id<Statement> { return this.rows.at(row - 1); }

    // The list and then the row `after`. Zero stands for nothing, here and in the result.
    list(this: mut<Tails>, frame: mut<Frame>, source: Source, flags: Flags, list: uint32, after: uint32): uint32 {
        let pending = new Uint32Vector(0xffff_ffff);
        let result = after;
        for (let rest = list; rest !== 0; rest = source.releases.rest(rest)) {
            const same = this.known.lookup(rest, after);
            if (same !== null) {
                result = same;
                break;
            }
            pending.append(rest);
        }
        // Several exits share the rows, so they come from none.
        const mark = frame.link.tree.current;
        frame.link.tree.from(0);
        while (pending.count() !== 0) {
            const next = pending.pop();
            const step = source.releases.first(next);
            const first = releaseStep(frame, source, flags, step);
            const others = result === 0 ? null : this.at(result);
            const row = followed(frame.link.tree, first, source.releases.fails(step), others);
            this.rows.append(row);
            result = this.rows.count();
            this.known.insert(next, after, result);
        }
        frame.link.tree.from(mark);
        return result;
    }
}

// What comes after a release that can throw runs in any case.
function followed(tree: mut<Tree>, first: Id<Statement>, throws: boolean, rest: Id<Statement> | null): Id<Statement> {
    if (rest === null) return first;
    if (!throws) return tree.addStatement(new Tail(first, rest));
    let one = new IdList<Statement>();
    one.append(first);
    const body = tree.block(one);
    let others = new IdList<Statement>();
    others.append(rest);
    const after = tree.block(others);
    return tree.addStatement(new Protect(body, new Finalized(after)));
}
