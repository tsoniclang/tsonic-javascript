import { bounds, otherText } from "./fault.mjs";

// A place between two characters of a text, counted in units of UTF-16. It never changes.
class Position {
    constructor(text, at) {
        this.text = text;
        this.at = at;
    }
}

export function startOf(text) { return new Position(text, 0); }
export function endOf(text) { return new Position(text, text.length); }

// The number of a place that has to belong to `text`.
export function placeIn(text, position, operation, site, start, end) {
    if (position.text !== text) otherText(operation, site, start, end);
    return position.at;
}

// `from` is a number of `placeIn`, or 0.
export function findText(text, part, from) {
    const at = text.indexOf(part, from);
    return at < 0 ? null : new Position(text, at);
}

export function findLast(text, part) {
    const at = text.lastIndexOf(part);
    return at < 0 ? null : new Position(text, at);
}

export function afterText(position, part) {
    return position.text.startsWith(part, position.at) ? new Position(position.text, position.at + part.length) : null;
}

export function codeAt(position) { return position.at === position.text.length ? null : position.text.codePointAt(position.at); }

export function nextPlace(position) {
    const { text, at } = position;
    if (at === text.length) return null;
    return new Position(text, at + ((text.charCodeAt(at) & 0xfc00) === 0xd800 ? 2 : 1));
}

export function previousPlace(position) {
    const { text, at } = position;
    if (at === 0) return null;
    return new Position(text, at - ((text.charCodeAt(at - 1) & 0xfc00) === 0xdc00 ? 2 : 1));
}

// The part between two numbers of `placeIn`.
export function sliceText(text, from, to, operation, site, start, end) {
    if (to < from) bounds(operation, site, start, end);
    return text.slice(from, to);
}

// The place with a number in UTF-16, or null inside of a character and behind the end.
export function placeAt(text, at) {
    if (at > text.length || (at > 0 && at < text.length && (text.charCodeAt(at) & 0xfc00) === 0xdc00)) return null;
    return new Position(text, at);
}
