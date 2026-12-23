import { Id } from "@base/id";
import { ClassType, InterfaceType, LibraryType, Primitive, Signature, type Type, type TypeId, type TypeRow, UnionType } from "@types/type-rows";
import { domainFloat64, domainInt16, domainInt64, domainInt8, domainUInt16, domainUInt64, domainUInt8, type Library, libraryArray, libraryIndex, libraryList, libraryPosition, librarySlice,
    NumericDomain } from "@names/standard";
import { appendRow, createList, type List, rowAt } from "@platform/list";
import type { ClassLayout } from "@core/layout";
import { categoryHandle } from "@source/facts";
import type { Program } from "@program/program";
import { type Kind, kindAbsence, kindBoolean, kindString } from "@types/domains";
import type { Types } from "@types/formation";
import { type borrow, Error, type ImplicitlyCopyable, is, type uint32 } from "@platform/core";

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

// A truth value, a text, a position in one, an index or absence.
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
    // Whether it is a `Uint8Array`.
    readonly packed: boolean;

    constructor(element: TypeId, length: uint32, packed: boolean) {
        this.element = element;
        this.length = length;
        this.packed = packed;
    }
}

export class ListShape implements ImplicitlyCopyable {
    readonly element: TypeId;
    // Whether the elements are in the field `data` of an object of the runtime, which is a `Uint8Array`.
    readonly packed: boolean;

    constructor(element: TypeId, packed: boolean) {
        this.element = element;
        this.packed = packed;
    }
}

// An object with a part of an array: its storage, the first index and the number of elements.
export class SliceShape implements ImplicitlyCopyable {
    readonly element: TypeId;

    constructor(element: TypeId) { this.element = element; }
}

// An object of a library, which the program only passes on.
export class HandleShape implements ImplicitlyCopyable {
    constructor() {}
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
    // Absence is an arm.
    readonly nullable: boolean;

    constructor(count: uint32, tagged: boolean, nullable: boolean) {
        this.count = count;
        this.tagged = tagged;
        this.nullable = nullable;
    }
}

export type Shape = PlainShape | NumberShape | HandleShape | ClassShape | ArrayShape | ListShape | SliceShape | FunctionShape | ViewShape | ResourceShape
    | UnionShape;

function formOf(type: Type): Form {
    if (is<Primitive>(type)) return plainForm(type.domain);
    if (is<LibraryType>(type)) return type.family.same(libraryIndex) ? formNumber : formObject;
    return is<Signature>(type) ? formFunction : formObject;
}

function plainForm(kind: Kind): Form {
    const subject = kind.subject;
    if (is<NumericDomain>(subject)) return wide(subject) ? formBigInt : formNumber;
    if (kind.same(kindAbsence)) return formNull;
    if (kind.same(kindBoolean)) return formBoolean;
    return kind.same(kindString) ? formString : formObject;
}

export function wide(domain: NumericDomain): boolean { return domain.same(domainInt64) || domain.same(domainUInt64); }

// The number of bits.
export function width(domain: NumericDomain): uint32 {
    if (domain.same(domainInt8) || domain.same(domainUInt8)) return 8;
    if (domain.same(domainInt16) || domain.same(domainUInt16)) return 16;
    return wide(domain) || domain.same(domainFloat64) ? 64 : 32;
}

function nullable(types: Types, union: TypeId): boolean {
    for (let position: uint32 = 0; position < types.alternativeCount(union); position += 1) {
        if (formOf(types.at(types.alternative(union, position)).shape).same(formNull)) return true;
    }
    return false;
}

// Two arms with the same form need a tag.
function ambiguous(types: Types, union: TypeId): boolean {
    const count = types.alternativeCount(union);
    for (let left: uint32 = 1; left < count; left += 1) {
        const form = formOf(types.at(types.alternative(union, left)).shape);
        for (let right: uint32 = 0; right < left; right += 1) {
            if (formOf(types.at(types.alternative(union, right)).shape).same(form)) return true;
        }
    }
    return false;
}

function bytes(types: Types, element: TypeId): boolean {
    const subject = types.kind(element).subject;
    return is<NumericDomain>(subject) && subject.same(domainUInt8);
}

function libraryShape(types: Types, type: TypeId, library: Library): Shape {
    if (library.same(libraryIndex)) return new PlainShape(formNumber);
    if (library.same(libraryPosition)) return new PlainShape(formObject);
    if (library.arity === 0) return new ResourceShape(library, null);
    const payload = types.argument(type, 0);
    if (library.same(libraryList)) return new ListShape(payload, bytes(types, payload));
    if (library.same(librarySlice)) return new SliceShape(payload);
    if (!library.same(libraryArray)) return new ResourceShape(library, payload);
    const length = types.size(types.extent(type));
    if (length === null) throw new Error("Open array length");
    return new ArrayShape(payload, length, bytes(types, payload));
}

function plainShape(kind: Kind): Shape | null {
    const subject = kind.subject;
    if (is<NumericDomain>(subject)) return new NumberShape(subject);
    return kind.same(kindAbsence) || kind.same(kindBoolean) || kind.same(kindString) ? new PlainShape(plainForm(kind)) : null;
}

// Null for a type that no value has.
function shapeOf(program: Program, type: TypeId): Shape | null {
    const types: borrow<Types> = program.types;
    const row = types.at(type);
    if (row.open || row.patterned) return null;
    const shape = row.shape;
    if (is<Primitive>(shape)) return plainShape(shape.domain);
    if (is<LibraryType>(shape)) return libraryShape(types, type, shape.family);
    if (is<UnionType>(shape)) return new UnionShape(types.alternativeCount(type), ambiguous(types, type), nullable(types, type));
    if (is<Signature>(shape)) return new FunctionShape();
    if (is<InterfaceType>(shape)) return new ViewShape();
    if (!is<ClassType>(shape)) return null;
    const layout = program.rows.classLayout(type);
    if (layout === null) return null;
    const category = layout.form.category;
    return category !== null && category.same(categoryHandle) ? new HandleShape() : new ClassShape(layout);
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
            const type = new Id<TypeRow>(position);
            appendRow(this.rows, shapeOf(program, type));
            appendRow(this.forms, formOf(program.types.at(type).shape));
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

    // Whether the value of this arm is in the field `value`. Absence has no object, and an arm that is a union with tags
    // is the object itself.
    encloses(union: TypeId, arm: TypeId): boolean {
        return this.tagged(union) && !this.tagged(arm) && !this.form(arm).same(formNull);
    }

    nullable(type: TypeId): boolean {
        const shape = this.at(type);
        return is<UnionShape>(shape) ? shape.nullable : this.form(type).same(formNull);
    }
}
