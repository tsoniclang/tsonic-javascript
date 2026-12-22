import { Id } from "@base/id";
import { rootScope, type ScopeMark } from "@core/marks";
import type { OperationId, OperationRow } from "@core/operation";
import type { borrow, uint32 } from "tsonic/core";
import { Marks } from "../layout/graph.js";
import { type Outline, Spot } from "./outline.js";
import type { Regions } from "./regions.js";

// The blocks of a body together with the regions of its scopes. A region has the number of its scope after all blocks.
export class Levels {
    private readonly outline: borrow<Outline, outline>;
    private readonly regions: borrow<Regions, regions>;
    private depths: Marks;

    constructor(outline: Outline, regions: Regions, scopes: uint32) {
        this.outline = outline;
        this.regions = regions;
        this.depths = new Marks(outline.count() + scopes);
        this.depths.set(outline.count() + rootScope().position, 1);
        for (let block: uint32 = 1; block < outline.count(); block += 1) {
            const around = this.around(new Spot(block, 0));
            const depth = this.depths.at(around.block) + 1;
            this.depths.set(block, depth);
            const scope = outline.scopeOf(block);
            if (scope !== null) this.depths.set(outline.count() + scope.position, depth + 1);
        }
    }

    count(): uint32 { return this.depths.count(); }

    // The innermost block or region of a position in a block.
    private innermost(spot: Spot): Spot {
        const scope = this.outline.scopeOf(spot.block);
        if (scope === null || this.regions.around(this.outline, spot) === null) return spot;
        return new Spot(this.outline.count() + scope.position, spot.position);
    }

    operation(id: OperationId): Spot { return this.innermost(this.outline.spot(id)); }

    // The position in the next block outside.
    around(spot: Spot): Spot {
        const blocks = this.outline.count();
        if (spot.block < blocks) return this.operation(new Id<OperationRow>(this.outline.owner(spot.block) - 1));
        const region = this.regions.at(new Id<ScopeMark>(spot.block - blocks));
        return region === null ? spot : new Spot(region.block, region.first);
    }

    // The position from which the `catch` or `finally` of the scope sees the slots of this one.
    outside(scope: Id<ScopeMark>, spot: Spot): Spot {
        const region = this.regions.at(scope);
        return region === null ? spot : this.join(spot, new Spot(region.block, region.first));
    }

    // The first of two positions in the innermost block that contains both.
    join(left: Spot, right: Spot): Spot {
        let first = left;
        let second = right;
        while (first.block !== second.block) {
            if (this.depths.at(first.block) >= this.depths.at(second.block)) first = this.around(first);
            else second = this.around(second);
        }
        return first.position <= second.position ? first : second;
    }
}
