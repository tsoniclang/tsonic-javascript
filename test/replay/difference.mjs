const parts = value => typeof value === "object" && value !== null;

// 0.2.0 had a third convention, for a loan that later is passed with an address or without one.
const equal = (recorded, found) => recorded === found || recorded === "Cell" && (found === "Location" || found === "Direct");

// The places where two JSON values differ. A part that is missing counts as null.
export function differences(recorded, found, at = "") {
    if (!parts(recorded) || !parts(found) || Array.isArray(recorded) !== Array.isArray(found)) {
        return equal(recorded, found) ? [] : [{ at, recorded, found }];
    }
    const names = new Set([...Object.keys(recorded), ...Object.keys(found)]);
    return [...names].flatMap(name =>
        differences(recorded[name] ?? null, found[name] ?? null, at === "" ? name : at + "." + name));
}

// What is wrong with the outcome of a case, as texts. `row` is the intended difference of the case, or undefined.
export function complaints(recorded, found, row) {
    if (row === undefined) return differences(recorded, found).map(described);
    if (differences(recorded, found).length === 0) return ["no longer differs, but has a row for " + row.reason.document + ": " + row.reason.entry];
    return differences(row.expected(recorded), found).map(difference => "differs from its row: " + described(difference));
}

function described({ at, recorded, found }) {
    return at + ": " + JSON.stringify(recorded) + " expected, " + JSON.stringify(found) + " found";
}
