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
