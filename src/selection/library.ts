import type { IdList } from "@base/id-list";
import { TextIndex } from "@base/text-index";
import { type Uint32Vector, zeros } from "@base/uint32-vector";
import type { ExternalId, ExternalKey } from "@core/key";
import type { Origin } from "@core/origin";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import type { External } from "@program/boundary";
import type { Program } from "@program/program";
import { Error, type ImplicitlyCopyable, move, type mut, type uint32 } from "@platform/core";
import { concat } from "../platform/format.js";
import { codeProvider, JavaScriptDiagnostic, siteOf } from "./diagnostic.js";

// How a function without a body is called.
class LinkForm implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
    same(other: LinkForm): boolean { return this.label === other.label; }
}

// How a module gives an export.
class LinkAccess implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
    same(other: LinkAccess): boolean { return this.label === other.label; }
}

// What happens to a value between the program and a library.
class ConversionForm implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
    same(other: ConversionForm): boolean { return this.label === other.label; }
}

export type { ConversionForm, LinkAccess, LinkForm };

export const formNative = new LinkForm("native");
const formFunction = new LinkForm("function");
export const formRead = new LinkForm("read");
export const formWrite = new LinkForm("write");

export const accessNamed = new LinkAccess("named");
export const accessMember = new LinkAccess("member");
const accessDefault = new LinkAccess("default");

export const convertSame = new ConversionForm("same");
export const convertText = new ConversionForm("text");
export const convertNull = new ConversionForm("null");
export const convertUndefined = new ConversionForm("undefined");
export const convertFunction = new ConversionForm("function");
export const convertUnion = new ConversionForm("union");

function unknown(what: string, text: string): Error { return new Error(concat(concat("Unknown ", what), concat(": ", text))); }

export function formOf(text: string): LinkForm {
    if (text === formNative.label) return formNative;
    if (text === formFunction.label) return formFunction;
    if (text === formRead.label) return formRead;
    if (text === formWrite.label) return formWrite;
    throw unknown("form of a link", text);
}

export function accessOf(text: string): LinkAccess {
    if (text === accessNamed.label) return accessNamed;
    if (text === accessMember.label) return accessMember;
    if (text === accessDefault.label) return accessDefault;
    throw unknown("access of a link", text);
}

// A conversion is followed by its parts, each with its own.
export class Conversion implements ImplicitlyCopyable {
    readonly kind: ConversionForm;
    readonly parts: uint32;

    constructor(kind: ConversionForm, parts: uint32) {
        this.kind = kind;
        this.parts = parts;
    }

    // Whether the kind has this number of parts.
    complete(): boolean {
        if (this.kind.same(convertSame) || this.kind.same(convertText)) return this.parts === 0;
        if (this.kind.same(convertNull) || this.kind.same(convertUndefined)) return this.parts === 1;
        return this.parts !== 0;
    }
}

export function conversionOf(text: string, parts: uint32): Conversion {
    if (text === convertSame.label) return new Conversion(convertSame, parts);
    if (text === convertText.label) return new Conversion(convertText, parts);
    if (text === convertNull.label) return new Conversion(convertNull, parts);
    if (text === convertUndefined.label) return new Conversion(convertUndefined, parts);
    if (text === convertFunction.label) return new Conversion(convertFunction, parts);
    if (text === convertUnion.label) return new Conversion(convertUnion, parts);
    throw unknown("conversion", text);
}

// The export of a module. The specifier is the one that an output module uses.
export class LibraryExport implements ImplicitlyCopyable {
    readonly specifier: string;
    readonly access: LinkAccess;
    readonly name: string;

    constructor(specifier: string, access: LinkAccess, name: string) {
        this.specifier = specifier;
        this.access = access;
        this.name = name;
    }
}

export class FunctionLink implements ImplicitlyCopyable {
    // The id of the declaration.
    readonly id: string;
    readonly form: LinkForm;
    readonly target: LibraryExport;
    // The position of its first conversion.
    readonly first: uint32;

    constructor(id: string, form: LinkForm, target: LibraryExport, first: uint32) {
        this.id = id;
        this.form = form;
        this.target = target;
        this.first = first;
    }
}

// The links of the caller, in the order in which they were added.
export class SuppliedLinks {
    functions: List<FunctionLink>;
    conversions: List<Conversion>;

    constructor() {
        this.functions = createList<FunctionLink>();
        this.conversions = createList<Conversion>();
    }

    add(this: mut<SuppliedLinks>, id: string, form: LinkForm, target: LibraryExport): void {
        appendRow(this.functions, new FunctionLink(id, form, target, rowCount(this.conversions)));
    }

    convert(this: mut<SuppliedLinks>, conversion: Conversion): void { appendRow(this.conversions, conversion); }

    // The end of the conversions of a link.
    end(position: uint32): uint32 {
        const next = position + 1;
        return next < rowCount(this.functions) ? rowAt(this.functions, next).first : rowCount(this.conversions);
    }
}

// How many of the inputs and the result are loans for change.
export function places(program: Program, external: External): uint32 {
    const signature = external.signature;
    let result: uint32 = signature.content.mutable() ? 1 : 0;
    for (let position: uint32 = 0; position < signature.inputs.count; position += 1) {
        if (program.rows.inputs.at(program.rows.pool.at(signature.inputs, position)).content.mutable()) result += 1;
    }
    return result;
}

// The links of the functions that the output uses, in the order of their first use.
export class FunctionLinks {
    rows: List<FunctionLink>;
    private conversions: List<Conversion>;
    // By conversion: the position after its last part.
    private ends: Uint32Vector;
    // By external function: the position of its row plus one.
    private positions: Uint32Vector;

    constructor(externals: uint32, conversions: uint32) {
        this.rows = createList<FunctionLink>();
        this.conversions = createList<Conversion>();
        this.ends = zeros(conversions);
        this.positions = zeros(externals);
    }

    at(external: ExternalId): FunctionLink {
        const position = this.positions.at(external.position);
        if (position === 0) throw new Error("A function without a body that was not found before");
        return rowAt(this.rows, position - 1);
    }

    conversion(position: uint32): Conversion { return rowAt(this.conversions, position); }

    // The conversion after this one and its parts.
    after(position: uint32): uint32 { return this.ends.at(position); }

    // Adds a link. The result is false if its conversions are not exactly those of so many values.
    add(this: mut<FunctionLinks>, external: ExternalId, supplied: SuppliedLinks, position: uint32, values: uint32): boolean {
        const link = rowAt(supplied.functions, position);
        const end = supplied.end(position);
        const first = rowCount(this.conversions);
        for (let from = link.first; from < end; from += 1) appendRow(this.conversions, rowAt(supplied.conversions, from));
        const last = rowCount(this.conversions);
        appendRow(this.rows, new FunctionLink(link.id, link.form, link.target, first));
        this.positions.replace(external.position, rowCount(this.rows));
        // The parts of a conversion come after it, so their ends are known.
        for (let from = last; from > first; from -= 1) {
            const found = this.measure(from - 1, last);
            if (found === null) return false;
            this.ends.replace(from - 1, found);
        }
        const reached = this.skip(first, values, last);
        return reached !== null && reached === last;
    }

    // The position after so many conversions, or null if there are fewer.
    private skip(from: uint32, count: uint32, last: uint32): uint32 | null {
        let position = from;
        for (let part: uint32 = 0; part < count; part += 1) {
            if (position >= last) return null;
            position = this.ends.at(position);
        }
        return position;
    }

    private measure(position: uint32, last: uint32): uint32 | null {
        const row = rowAt(this.conversions, position);
        if (!row.complete()) return null;
        const end = this.skip(position + 1, row.parts, last);
        if (end === null || !row.kind.same(convertUnion)) return end;
        // Only these parts of a union can be told apart.
        let part = position + 1;
        while (part < end) {
            const kind = rowAt(this.conversions, part).kind;
            if (!kind.same(convertSame) && !kind.same(convertText) && !kind.same(convertFunction)) return null;
            part = this.ends.at(part);
        }
        return end;
    }
}

// How many conversions a link needs, or null if its form does not fit the function.
function wanted(program: Program, external: External, link: FunctionLink): uint32 | null {
    const count = external.signature.inputs.count;
    if (link.form.same(formNative)) return 0;
    if (places(program, external) !== 0) return null;
    if (link.form.same(formRead)) return count === 0 ? 1 : null;
    if (link.form.same(formWrite)) return count === 1 && link.target.access.same(accessMember) ? 2 : null;
    return count + 1;
}

// By function that is used: the position of its link plus one, and whether there is another one.
class Supply {
    first: Uint32Vector;
    repeated: Uint32Vector;

    constructor(program: Program, used: IdList<ExternalKey>, supplied: SuppliedLinks) {
        const count = used.count();
        let ids = new TextIndex(0xffff_fff0);
        for (let position: uint32 = 0; position < count; position += 1) ids.intern(program.rows.externals.at(used.at(position)).rules.id);
        this.first = zeros(count);
        this.repeated = zeros(count);
        for (let position: uint32 = 0; position < rowCount(supplied.functions); position += 1) {
            const found = ids.lookup(rowAt(supplied.functions, position).id);
            // A function that the output does not use needs no link.
            if (found === null) continue;
            if (this.first.at(found) === 0) this.first.replace(found, position + 1);
            else this.repeated.replace(found, 1);
        }
    }
}

// The link of every function without a body that is used. `origins` has the first use of each.
export function selectLinks(program: Program, used: IdList<ExternalKey>, origins: List<Origin>,
    supplied: SuppliedLinks): FunctionLinks | JavaScriptDiagnostic {
    const supply = new Supply(program, used, supplied);
    let links = new FunctionLinks(program.rows.externals.count(), rowCount(supplied.conversions));
    for (let position: uint32 = 0; position < used.count(); position += 1) {
        const id = used.at(position);
        const external = program.rows.externals.at(id);
        const found = supply.first.at(position);
        let problem: string | null = null;
        if (found === 0) problem = " has no link";
        else if (supply.repeated.at(position) !== 0) problem = " has two links";
        else {
            const count = wanted(program, external, rowAt(supplied.functions, found - 1));
            if (count === null || !links.add(id, supplied, found - 1, count)) problem = " has a link that does not fit its inputs";
        }
        if (problem === null) continue;
        return new JavaScriptDiagnostic(codeProvider, concat(external.name, problem), siteOf(program, rowAt(origins, position)));
    }
    return move(links);
}
