import { bounds } from "./fault.mjs";

// The part from `from` up to and without `to` of `count` elements.
export function checkPart(count, from, to, operation, site, start, end) {
    if (from > to || to > count) bounds(operation, site, start, end);
}

export function checkSplit(count, at, operation, site, start, end) {
    if (at > count) bounds(operation, site, start, end);
}
