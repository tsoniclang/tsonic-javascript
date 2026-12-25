import type { ImplicitlyCopyable } from "@platform/core";

// A generated file of the output. The runtime files are copied by the caller.
export class JavaScriptFile implements ImplicitlyCopyable {
    readonly path: string;
    readonly text: string;
    // The path of the source file, as messages show it, or null for a text that comes from none.
    readonly source: string | null;
    // The field of that name of a source map with this one source.
    readonly mappings: string;

    constructor(path: string, text: string, source: string | null, mappings: string) {
        this.path = path;
        this.text = text;
        this.source = source;
        this.mappings = mappings;
    }
}
