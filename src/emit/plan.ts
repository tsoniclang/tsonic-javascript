import { move } from "tsonic/core";
import { Exits } from "./exits.js";
import { Homes } from "./homes.js";
import { Outline } from "./outline.js";
import { Regions } from "./regions.js";
import type { Source } from "./source.js";

// What is known about a body before it is written.
export class Plan {
    readonly outline: Outline;
    readonly exits: Exits;
    readonly regions: Regions;
    readonly homes: Homes;

    constructor(source: Source) {
        const outline = new Outline(source.code.body);
        const exits = new Exits(source.code, source.layout.releasing, outline);
        const regions = new Regions(source.code, outline, exits);
        this.homes = new Homes(source, outline, exits, regions);
        this.outline = move(outline);
        this.exits = move(exits);
        this.regions = move(regions);
    }
}
