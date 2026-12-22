import { IdList } from "@base/id-list";
import { Uint32Vector } from "@base/uint32-vector";
import { Block } from "@core/block";
import type { BodyRows } from "@core/body";
import { Choose, Loop, Protect, Scope } from "@core/control";
import type { OperationId, OperationRow } from "@core/operation";
import { is, move, type mut, type uint32 } from "tsonic/core";

// Blocks that still have operations. The last one runs next.
class OpenBlocks {
    private firsts: Uint32Vector;
    private counts: Uint32Vector;

    constructor() {
        this.firsts = new Uint32Vector(0xffff_ffff);
        this.counts = new Uint32Vector(0xffff_ffff);
    }

    count(): uint32 { return this.firsts.count(); }

    push(this: mut<OpenBlocks>, block: Block): void {
        if (block.count === 0) return;
        this.firsts.append(block.first);
        this.counts.append(block.count);
    }

    // The next operation, as a block of its own.
    next(this: mut<OpenBlocks>): Block {
        const last = this.firsts.count() - 1;
        const first = this.firsts.at(last);
        const count = this.counts.at(last);
        if (count === 1) {
            this.firsts.pop();
            this.counts.pop();
        } else {
            this.firsts.replace(last, first + 1);
            this.counts.replace(last, count - 1);
        }
        return new Block(first, 1);
    }
}

function open(blocks: mut<OpenBlocks>, rows: BodyRows, id: OperationId): void {
    const operation = rows.operations.at(id).operation;
    if (is<Scope>(operation)) blocks.push(operation.body);
    else if (is<Choose>(operation)) {
        blocks.push(operation.no);
        blocks.push(operation.yes);
    } else if (is<Loop>(operation)) {
        blocks.push(operation.step);
        blocks.push(operation.body);
    } else if (is<Protect>(operation)) {
        const finalizer = operation.finalizer;
        if (finalizer !== null) blocks.push(finalizer.body);
        const handler = operation.handler;
        if (handler !== null) blocks.push(handler.body);
        blocks.push(operation.body);
    }
}

// All operations of a body as they are written, an operation before those in its blocks.
export function written(rows: BodyRows, root: Block): IdList<OperationRow> {
    let result = new IdList<OperationRow>();
    let blocks = new OpenBlocks();
    blocks.push(root);
    while (blocks.count() !== 0) {
        const id = rows.operation(blocks.next(), 0);
        result.append(id);
        open(blocks, rows, id);
    }
    return move(result);
}
