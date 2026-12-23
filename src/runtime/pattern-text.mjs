import { readFlags, readPattern } from "./reader.mjs";

// The reader of the language decides whether the pattern is right, and not the engine, which can know more or less.
export function createPattern(text, flags) {
    const mistake = readPattern(text) ?? (flags === null ? null : mistakeIn(flags));
    if (mistake !== null) throw new Error(mistake.reason);
    return new RegExp(text === "" ? "(?:)" : text, "dg" + (flags ?? "") + "u");
}

// The reader gives the flags or a mistake, and only a mistake has a reason.
function mistakeIn(flags) {
    const { value } = readFlags(flags);
    return "reason" in value ? value : null;
}
