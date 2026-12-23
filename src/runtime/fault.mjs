// The failures of the language. Generated code tests in place and calls one of these only when the test fails.
// `site` names the package and the source file; `start` and `end` are the position of the operation in the source.
function fault(Kind, category, operation, site, start, end) {
    const error = new Kind(category);
    error.category = category;
    error.operation = operation;
    error.packageInstance = site.packageInstance;
    error.source = site.source;
    error.start = start;
    error.end = end;
    throw error;
}

export function divisor(operation, site, start, end) { fault(RangeError, "ZeroDivisor", operation, site, start, end); }
export function overflow(operation, site, start, end) { fault(RangeError, "Overflow", operation, site, start, end); }
export function shift(operation, site, start, end) { fault(RangeError, "ShiftRange", operation, site, start, end); }
export function conversion(operation, site, start, end) { fault(RangeError, "ConversionRange", operation, site, start, end); }
export function bounds(operation, site, start, end) { fault(RangeError, "Bounds", operation, site, start, end); }
export function missing(operation, site, start, end) { fault(RangeError, "KeyMissing", operation, site, start, end); }
export function otherText(operation, site, start, end) { fault(RangeError, "OtherText", operation, site, start, end); }
export function emptyText(operation, site, start, end) { fault(RangeError, "EmptyText", operation, site, start, end); }
export function reentry(operation, site, start, end) { fault(Error, "LockReentry", operation, site, start, end); }
