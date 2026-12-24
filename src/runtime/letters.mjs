// Upper and lower case with the letters of Unicode 17.0. An older platform has 16.0. What is different is written down here.
const newer = "\u{16ebb}".toUpperCase() !== "\u{16ebb}";

const small = /[\ua7cf\ua7d3\ua7d5\u{16ebb}-\u{16ed3}]/gu, large = /[\ua7ce\ua7d2\ua7d4\u{16ea0}-\u{16eb8}]/gu;

// The properties Cased and Case_Ignorable, which decide whether a Σ is at the end of a word.
const cased = String.raw`[[\p{Cased}\ua7ce\ua7cf\ua7d2\ua7d4\u{16ea0}-\u{16eb8}\u{16ebb}-\u{16ed3}]--\u0295]`;
const marks = String.raw`\u{1acf}-\u{1add}\u{1ae0}-\u{1aeb}\ua7f1\u{10ec5}\u{10efa}\u{10efb}\u{11b60}\u{11b62}-\u{11b64}\u{11b66}\u{11dd9}\u{16ff2}\u{16ff3}\u{1e6e3}\u{1e6e6}\u{1e6ee}\u{1e6ef}\u{1e6f5}\u{1e6ff}`;
const ignored = String.raw`[\p{Case_Ignorable}${marks}]`;
const different = new RegExp(String.raw`[\u0295\ua7ce\ua7cf\ua7d2\ua7d4\u{16ea0}-\u{16eb8}\u{16ebb}-\u{16ed3}${marks}]`, "u");
const last = newer ? null : new RegExp(`(?<=[${cased}--${ignored}]${ignored}*)Σ(?!${ignored}*[${cased}--${ignored}])`, "gv");

function upperOlder(text) {
    return text.toUpperCase().replace(small, letter => String.fromCodePoint(letter.codePointAt(0) - (letter.length === 1 ? 1 : 0x1b)));
}

function lowerOlder(text) {
    if (!different.test(text)) return text.toLowerCase();
    return text.replace(last, "ς").replaceAll("Σ", "σ").toLowerCase()
        .replace(large, letter => String.fromCodePoint(letter.codePointAt(0) + (letter.length === 1 ? 1 : 0x1b)));
}

export const upperText = newer ? text => text.toUpperCase() : upperOlder;
export const lowerText = newer ? text => text.toLowerCase() : lowerOlder;
