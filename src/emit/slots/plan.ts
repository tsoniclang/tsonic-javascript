import { move } from "@platform/core";
import { Exits } from "@program/targets/exits";
import { Homes } from "./homes.js";
import { Levels } from "./levels.js";
import { Outline } from "@program/rows/outline";
import { Regions } from "@program/targets/regions";
import type { Source } from "../frame/source.js";

// What is known about a body before it is written.
export class Plan {
    readonly outline: Outline;
    readonly exits: Exits;
    readonly regions: Regions;
    readonly levels: Levels;
    readonly homes: Homes;

    constructor(source: Source) {
        const outline = new Outline(source.code.body);
        const exits = new Exits(source.code, source.program.types, source.layout.releasing, source.releases, outline);
        const regions = new Regions(source.code, outline, exits);
        const levels = new Levels(outline, regions, source.code.body);
        this.homes = new Homes(source, outline, exits, levels);
        this.levels = move(levels);
        this.outline = move(outline);
        this.exits = move(exits);
        this.regions = move(regions);
    }
}
