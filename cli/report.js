import { explanation } from "./messages.js";

// A place in the settings has no line, because the compiler does not have their text.
function place({ path, line, column }) {
    return line === null ? path : path + ":" + (line + 1) + ":" + (column + 1);
}

function invalid({ code, field, item, module, path }) {
    return [[code, field, path ?? module, item, explanation(code)].filter(part => part !== null).join(" ")];
}

function limited({ kind, dimension, operation, used, requested, ceiling, trail }) {
    const lines = [["Frontend", kind, "exceeded for", dimension, "during", operation, "used", used, "requested", requested,
        "limit", ceiling].join(" ")];
    for (const { module, start } of trail) {
        if (module !== null) lines.push("  at " + module + (start === null ? "" : "@" + start));
    }
    return lines;
}

function refused({ code, site, spelling, production, expected, actual, reason, related }, hint) {
    const parts = [place(site), code];
    if (spelling !== null) parts.push(JSON.stringify(spelling));
    if (production !== null) parts.push("in", production);
    if (expected !== null) parts.push("expected", expected);
    if (actual !== null) parts.push("found", actual);
    parts.push(explanation(code));
    if (reason !== null) parts.push(reason);
    if (hint !== null) parts.push(hint);
    return [parts.join(" "), ...related.map(row => "  related " + place(row))];
}

// The lines for a check without a program. `hint` gives a further sentence for a diagnostic, or null.
export function checkReport({ issue, limit, diagnostics }, hint = () => null) {
    if (issue !== null) return invalid(issue);
    if (limit !== null) return limited(limit);
    return diagnostics.flatMap(row => refused(row, hint(row)));
}

// The line for an emission without a project.
export function emissionReport({ diagnostic: { code, message, site }, internal }) {
    return (site === null ? "" : site.source + "@" + site.start + " ") + code + " " + message + (internal ? ": " + internal.cause.message : "");
}
