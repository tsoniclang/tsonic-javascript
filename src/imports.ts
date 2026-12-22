import { Error, type mut } from "./platform/core.js";
import { type Names, createNames, internName } from "./platform/names.js";
import { type List, appendRow, createList, rowCount } from "./platform/rows.js";
import { concat, decimal, identifier, join, join4, quote } from "./text.js";

export class Imports {
    private readonly prefix: string;
    private links: Names;
    private sources: List<string>;

    constructor(prefix: string) {
        this.prefix = concat(prefix, "import");
        this.links = createNames();
        this.sources = createList<string>();
    }

    link(this: mut<Imports>, specifier: string, name: string): string {
        const path = quote(specifier);
        const key = concat(path, quote(name));
        const position = internName(this.links, key);
        if (position === null) throw new Error("Exhausted import names");
        const local = concat(this.prefix, decimal(position));
        if (position === rowCount(this.sources)) {
            const head = join4("import { ", identifier(name) ? name : quote(name), " as ", local);
            appendRow(this.sources, join4(head, " } from ", path, ";"));
        }
        return local;
    }

    render(): string {
        return rowCount(this.sources) === 0 ? "" : concat(join(this.sources, "\n"), "\n\n");
    }
}
