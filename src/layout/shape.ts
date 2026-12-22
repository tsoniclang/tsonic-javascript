import { Id } from "@base/id";
import type { TypeDomain, TypeId } from "@base/ids";
import { domainInt64, domainUInt64, Library, libraryFin, libraryFixedArray, NumericDomain } from "@names/standard";
import { appendRow, createList, type List, rowAt } from "@platform/list";
import type { ClassLayout } from "@program/layout";
import type { Program } from "@program/program";
import { type Kind, kindAbsence, kindBoolean, kindCallable, kindInterface, kindNominal, kindString, kindUnion } from "@types/domains";
import type { Types } from "@types/formation";
import { type borrow, type ImplicitlyCopyable, is, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";

// What `typeof` or a comparison with `null` can tell about a value.
class Form implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
    same(other: Form): boolean { return this.label === other.label; }
}

export type { Form };

export const formNull = new Form("null");
export const formNumber = new Form("number");
export const formBigInt = new Form("bigint");
export const formBoolean = new Form("boolean");
export const formString = new Form("string");
export const formFunction = new Form("function");
export const formObject = new Form("object");

// A truth value, a text, an index or absence.
export class PlainShape implements ImplicitlyCopyable {
    readonly form: Form;

    constructor(form: Form) { this.form = form; }
}

export class NumberShape implements ImplicitlyCopyable {
    readonly domain: NumericDomain;

    constructor(domain: NumericDomain) { this.domain = domain; }
}

export class ClassShape implements ImplicitlyCopyable {
    readonly layout: ClassLayout;

    constructor(layout: ClassLayout) { this.layout = layout; }
}

export class ArrayShape implements ImplicitlyCopyable {
    readonly element: TypeId;
    readonly length: uint32;
    // The domain of the typed array, or null if an ordinary array holds the elements.
    readonly packed: NumericDomain | null;

    constructor(element: TypeId, length: uint32, packed: NumericDomain | null) {
        this.element = element;
        this.length = length;
        this.packed = packed;
    }
}

export class FunctionShape implements ImplicitlyCopyable {
    constructor() {}
}

// A class that is seen through an interface.
export class ViewShape implements ImplicitlyCopyable {
    constructor() {}
}

// An object of the runtime, for example `Shared<Item>` with `Item` as payload.
export class ResourceShape implements ImplicitlyCopyable {
    readonly library: Library;
    readonly payload: TypeId | null;

    constructor(library: Library, payload: TypeId | null) {
        this.library = library;
        this.payload = payload;
    }
}

export class UnionShape implements ImplicitlyCopyable {
    readonly count: uint32;
    readonly tagged: boolean;

    constructor(count: uint32, tagged: boolean) {
        this.count = count;
        this.tagged = tagged;
    }
}

export type Shape = PlainShape | NumberShape | ClassShape | ArrayShape | FunctionShape | ViewShape | ResourceShape | UnionShape;

function formOf(kind: Kind): Form {
    const subject = kind.subject;
    if (is<NumericDomain>(subject)) return wide(subject) ? formBigInt : formNumber;
    if (is<Library>(subject)) return subject.same(libraryFin) ? formNumber : formObject;
    if (kind.same(kindAbsence)) return formNull;
    if (kind.same(kindBoolean)) return formBoolean;
    if (kind.same(kindString)) return formString;
    return kind.same(kindCallable) ? formFunction : formObject;
}

export function wide(domain: NumericDomain): boolean { return domain.same(domainInt64) || domain.same(domainUInt64); }

// Two arms with the same form need a tag.
function ambiguous(types: Types, union: TypeId): boolean {
    const count = types.alternativeCount(union);
    for (let left: uint32 = 1; left < count; left += 1) {
        const form = formOf(types.kind(types.alternative(union, left)));
        for (let right: uint32 = 0; right < left; right += 1) {
            if (formOf(types.kind(types.alternative(union, right))).same(form)) return true;
        }
    }
    return false;
}

function libraryShape(types: Types, type: TypeId, library: Library): Shape {
    if (library.same(libraryFin)) return new PlainShape(formNumber);
    if (library.arity === 0) return new ResourceShape(library, null);
    const payload = types.argument(type, 0);
    if (!library.same(libraryFixedArray)) return new ResourceShape(library, payload);
    const length = types.size(types.extent(type));
    if (length === null) throw new Error("Open array length");
    const element = types.kind(payload).subject;
    return new ArrayShape(payload, length, is<NumericDomain>(element) ? element : null);
}

// Null for a type that no value has.
function shapeOf(program: Program, type: TypeId): Shape | null {
    const types: borrow<Types> = program.types;
    if (types.open(type) || types.patterned(type)) return null;
    const kind = types.kind(type);
    const subject = kind.subject;
    if (is<NumericDomain>(subject)) return new NumberShape(subject);
    if (is<Library>(subject)) return libraryShape(types, type, subject);
    if (kind.same(kindUnion)) return new UnionShape(types.alternativeCount(type), ambiguous(types, type));
    if (kind.same(kindCallable)) return new FunctionShape();
    if (kind.same(kindInterface)) return new ViewShape();
    if (kind.same(kindNominal)) {
        const layout = program.rows.classLayout(type);
        return layout === null ? null : new ClassShape(layout);
    }
    return kind.same(kindAbsence) || kind.same(kindBoolean) || kind.same(kindString) ? new PlainShape(formOf(kind)) : null;
}

// The JavaScript form of each closed type of a program.
export class Shapes {
    private rows: List<Shape | null>;
    private forms: List<Form>;

    constructor(program: Program) {
        this.rows = createList<Shape | null>();
        this.forms = createList<Form>();
        const count = program.types.count();
        for (let position: uint32 = 0; position < count; position += 1) {
            const type = new Id<TypeDomain>(position);
            appendRow(this.rows, shapeOf(program, type));
            appendRow(this.forms, formOf(program.types.kind(type)));
        }
    }

    // Whether the program has values of this type.
    closed(type: TypeId): boolean { return rowAt(this.rows, type.position) !== null; }

    at(type: TypeId): Shape {
        const shape = rowAt(this.rows, type.position);
        if (shape === null) throw new Error("Expected a closed type");
        return shape;
    }

    form(type: TypeId): Form { return rowAt(this.forms, type.position); }

    // Whether the union carries its payload in a field `value`.
    tagged(type: TypeId): boolean {
        const shape = rowAt(this.rows, type.position);
        return is<UnionShape>(shape) && shape.tagged;
    }
}
