import { TextIndex } from "@base/text-index";
import type { ImplicitlyCopyable, mut, uint32 } from "tsonic/core";
import { concat } from "../platform/format.js";
import type { RuntimeFile } from "../runtime/catalog.js";

// A generated file of the output. The runtime files are copied by the caller.
export class JavaScriptFile implements ImplicitlyCopyable {
    readonly path: string;
    readonly text: string;

    constructor(path: string, text: string) {
        this.path = path;
        this.text = text;
    }
}

export function runtimeSpecifier(file: RuntimeFile): string { return concat("./runtime/", file.name); }

// The runtime files that the output needs, each once, in the order of their first use.
export class RuntimeFiles {
    private names: TextIndex;

    constructor() { this.names = new TextIndex(0xffff_ffff); }

    use(this: mut<RuntimeFiles>, file: RuntimeFile): void {
        this.names.intern(file.name);
        const needs = file.needs;
        if (needs !== null) this.names.intern(needs);
    }

    count(): uint32 { return this.names.count(); }
    at(position: uint32): string { return this.names.key(position); }
}
