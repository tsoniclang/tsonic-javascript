import { readFile } from "node:fs/promises";

const sources = ["arguments", "body", "capture", "compiler", "constants", "construction", "copy", "deferred", "frame", "homes", "imports", "index", "locations",
    "mutex", "numbers", "plan", "procedure", "project", "release", "shared", "statements", "text", "unions", "units"];

const read = { normalWrite: "None", failureWrite: "None", retained: false, callback: "Never",
    condition: "None", obligation: null };

export function formats() {
    const source = "src/platform/format.ts";
    let text = 'import type { uint32 } from "tsonic/core";\n';
    const operations = [];
    function add(declaration, ...parameters) {
        operations.push({ start: text.length, parameters, failure: "MayFail", affinity: "Independent", reentrant: false, obligation: null });
        text += "export declare function " + declaration + ";\n";
    }
    add("concat(a: string, b: string): string", read, read);
    add("decimal(value: uint32): string", read);
    add("binaryDigits(high: uint32, low: uint32, single: boolean): string", read, read, read);
    add("integerDigits(high: uint32, low: uint32, signed: boolean): string", read, read, read);
    return { source, text, operations, revision: "javascript-format-1" };
}

export async function targetSources(add, map) {
    map("@platform/strings", "platform/strings.ts");
    map("@platform/unicode", "platform/unicode.ts");
    map("@platform/names", "platform/names.ts");
    map("@platform/input", "platform/input.ts");
    map("@platform/list", "platform/list.ts");
    const encode = new TextEncoder();
    const format = formats();
    add(format.source, encode.encode(format.text), format);
    add("src/platform/core.ts", encode.encode('export type { uint32, int32, mut, borrow, owned, origins, ImplicitlyCopyable } from "tsonic/core";\n'
        + 'export { move } from "tsonic/core";\nexport { Error } from "tsonic/resources";\n'));
    add("src/platform/characters.ts", encode.encode('export { scalarAt, findUnits, startsAt, sliceUnits, unitLength } from "@platform/strings";\n'
        + 'export { type TextPieces, createText, appendText, finishText, unicodeStart, unicodeContinue } from "@platform/unicode";\n'));
    add("src/platform/names.ts", encode.encode('export { type Names, createNames, nameCount, findName, internName } from "@platform/names";\n'));
    add("src/platform/rows.ts", encode.encode('export { type List, createList, rowCount, appendRow, replaceRow, editRow, popRow, rowAt as item } from "@platform/list";\n'));
    add("src/platform/vocabulary.ts", encode.encode('export type MutexOperation = string;\nexport type Profile = string;\nexport type Convention = string;\n'
        + 'export type JavaScriptArgument = string;\nexport type JavaScriptResult = string;\nexport type TargetCode = string;\n'));
    add("src/platform/defaults.ts", encode.encode('export { JavaScriptBinding, JavaScriptSelection, LoadingEvidence, NodeESM } from "../project.js";\n'));
    add("src/platform/input.ts", encode.encode('export { type InputList, inputCount, inputAt } from "@platform/input";\n'));
    for (const name of sources) {
        const path = "src/" + name + ".ts";
        add(path, await readFile(new URL("../" + path, import.meta.url)));
    }
}
