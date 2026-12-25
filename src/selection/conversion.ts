import { Uint32Vector } from "@base/identity/uint32-vector";
import { appendRow, createList, type List, rowAt } from "@platform/list";
import { Error, type ImplicitlyCopyable, type mut, type uint32 } from "@platform/core";
import { concat } from "../platform/format.js";

// What happens to a value between the program and a library.
class ConversionForm implements ImplicitlyCopyable {
    readonly label: string;
    // The fewest parts, and whether there can be more.
    readonly parts: uint32;
    readonly open: boolean;

    constructor(label: string, parts: uint32, open: boolean) {
        this.label = label;
        this.parts = parts;
        this.open = open;
    }

    same(other: ConversionForm): boolean { return this.label === other.label; }
}

export type { ConversionForm };

export const convertSame = new ConversionForm("same", 0, false);
export const convertText = new ConversionForm("text", 0, false);
export const convertError = new ConversionForm("error", 0, false);
export const convertBytes = new ConversionForm("bytes", 0, false);
// Any value. Both states without one become `null`.
export const convertUnknown = new ConversionForm("unknown", 0, false);
export const convertData = new ConversionForm("data", 0, false);
export const convertNull = new ConversionForm("null", 1, false);
export const convertUndefined = new ConversionForm("undefined", 1, false);
export const convertList = new ConversionForm("list", 1, false);
// A list for the last input. The library gets its elements as inputs of their own.
export const convertSpread = new ConversionForm("spread", 1, false);
export const convertTask = new ConversionForm("task", 1, false);
export const convertPromise = new ConversionForm("promise", 1, false);
// The last part is the result.
export const convertFunction = new ConversionForm("function", 1, true);
// A function whose last input is a list of all inputs that are left.
export const convertRest = new ConversionForm("rest", 2, true);
export const convertUnion = new ConversionForm("union", 1, true);
// Only for a native file, where `selection/native` makes them. Bytes that nobody copies:
export const convertView = new ConversionForm("view", 0, false);
// A record. The conversions of its fields are those of their types.
export const convertRecord = new ConversionForm("record", 0, false);
export const convertSlice = new ConversionForm("slice", 1, false);
export const convertSequence = new ConversionForm("sequence", 1, false);
export const convertAsyncSequence = new ConversionForm("async sequence", 1, false);

export function unknown(what: string, text: string): Error { return new Error(concat(concat("Unknown ", what), concat(": ", text))); }

function formNamed(text: string): ConversionForm {
    if (text === convertSame.label) return convertSame;
    if (text === convertText.label) return convertText;
    if (text === convertError.label) return convertError;
    if (text === convertBytes.label) return convertBytes;
    if (text === convertUnknown.label) return convertUnknown;
    if (text === convertData.label) return convertData;
    if (text === convertNull.label) return convertNull;
    if (text === convertUndefined.label) return convertUndefined;
    if (text === convertList.label) return convertList;
    if (text === convertSpread.label) return convertSpread;
    if (text === convertTask.label) return convertTask;
    if (text === convertPromise.label) return convertPromise;
    if (text === convertFunction.label) return convertFunction;
    if (text === convertRest.label) return convertRest;
    if (text === convertUnion.label) return convertUnion;
    throw unknown("conversion", text);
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
    complete(): boolean { return this.kind.open ? this.parts >= this.kind.parts : this.parts === this.kind.parts; }
}

export function conversionOf(text: string, parts: uint32): Conversion { return new Conversion(formNamed(text), parts); }

// Conversions one after the other. Those of one owner are a run of rows.
export class Conversions {
    private rows: List<Conversion>;
    // By conversion: the position after its last part. Zero if it is not known.
    private ends: Uint32Vector;

    constructor() {
        this.rows = createList<Conversion>();
        this.ends = new Uint32Vector(0xffff_ffff);
    }

    count(): uint32 { return this.ends.count(); }
    at(position: uint32): Conversion { return rowAt(this.rows, position); }

    // The conversion after this one and its parts.
    after(position: uint32): uint32 { return this.ends.at(position); }

    add(this: mut<Conversions>, conversion: Conversion): void {
        appendRow(this.rows, conversion);
        this.ends.append(0);
    }

    // The next row, whose parts follow. `close` says that all of them are there.
    open(this: mut<Conversions>, kind: ConversionForm, parts: uint32): uint32 {
        const position = this.count();
        this.add(new Conversion(kind, parts));
        return position;
    }

    close(this: mut<Conversions>, position: uint32): void {
        const end = this.count();
        this.ends.replace(position, end);
    }

    // Whether the rows from `first` up to `last` are exactly the conversions of so many values. It finds the ends.
    measure(this: mut<Conversions>, first: uint32, last: uint32, values: uint32): boolean {
        // The parts of a conversion come after it, so their ends are known.
        for (let position = last; position > first; position -= 1) {
            const end = this.end(position - 1, last);
            if (end === null) return false;
            this.ends.replace(position - 1, end);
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

    private end(position: uint32, last: uint32): uint32 | null {
        const row = rowAt(this.rows, position);
        if (!row.complete()) return null;
        const end = this.skip(position + 1, row.parts, last);
        return end === null || !row.kind.same(convertUnion) || this.distinct(position + 1, end) ? end : null;
    }

    // Whether the parts of a union can be told apart by the types to which they belong.
    private distinct(first: uint32, last: uint32): boolean {
        let part = first;
        while (part < last) {
            const kind = rowAt(this.rows, part).kind;
            if (kind.parts === 1 && !kind.open && !kind.same(convertList)) return false;
            if (kind.same(convertUnion)) return false;
            let other = this.ends.at(part);
            while (!kind.same(convertSame) && other < last) {
                if (rowAt(this.rows, other).kind.same(kind)) return false;
                other = this.ends.at(other);
            }
            part = this.ends.at(part);
        }
        return true;
    }
}
