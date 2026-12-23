import { bounds, order } from "./fault.mjs";

// The part from `from` up to and without `to` of `count` elements. The end is checked first.
export function checkPart(count, from, to, operation, site, start, end) {
    if (to > count) bounds(operation, site, start, end);
    if (from > to) order(operation, site, start, end);
}

export function joinPart({ data, start, count }, separator) {
    return (count === data.length ? data : data.slice(start, start + count)).join(separator);
}
