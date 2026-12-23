import { readdir, readFile } from "node:fs/promises";
import { sep } from "node:path";

const root = new URL("../src/", import.meta.url);
const read = { normalWrite: "None", failureWrite: "None", retained: false, callback: "Never",
    condition: "None", obligation: null };

// The external functions on text.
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

// Every file of `src` as a module of this repository. `add` gets the path, the bytes and the contract or null, and `map`
// gets each specifier `@folder/name` with the file of the frontend.
export async function targetSources(add, map) {
    const external = formats();
    const files = (await readdir(root, { recursive: true })).filter(path => path.endsWith(".ts")).map(path => "src/" + path.split(sep).join("/"));
    const imported = new Set();
    for (const path of [...files, external.source].sort()) {
        const own = path === external.source;
        const bytes = own ? Buffer.from(external.text) : await readFile(new URL("../" + path, import.meta.url));
        add(path, bytes, own ? external : null);
        for (const [, name] of bytes.toString().matchAll(/ from "@([a-z0-9/-]+)";$/gm)) imported.add(name);
    }
    for (const name of [...imported].sort()) map("@" + name, name + ".ts");
}
