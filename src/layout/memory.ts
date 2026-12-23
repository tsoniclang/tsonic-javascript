import { Id } from "@base/id";
import { type Uint32Vector, zeros } from "@base/uint32-vector";
import { type Library, libraryMutex } from "@names/standard";
import type { Program } from "@program/program";
import { appendRow, createList, type List, replaceRow, rowAt } from "@platform/list";
import type { TypeId, TypeRow } from "@types/type-rows";
import { type ImplicitlyCopyable, is, type mut, type uint32 } from "@platform/core";
import { ArrayShape, ClassShape, formNull, formNumber, formObject, formString, FunctionShape, HandleShape, ListShape, MapShape, NumberShape, PlainShape, ResourceShape,
    type Shape, type Shapes, UnionShape, width } from "./shape.js";

// The largest value beside the word of the lock.
const largest: uint32 = 0xffff_fff8;
const deepest: uint32 = 128;

// Why a type has no fixed size in shared memory.
export class Endless implements ImplicitlyCopyable {}
export class HoldsLoan implements ImplicitlyCopyable {}
export class TooLarge implements ImplicitlyCopyable {}
export class Unstored implements ImplicitlyCopyable {
    // What cannot be stored, as a word for the message.
    readonly name: string;

    constructor(name: string) { this.name = name; }
}

export type MemoryProblem = Endless | HoldsLoan | TooLarge | Unstored;

// The bytes in front of the arm of a union, which hold the position of the arm.
export function armBytes(arms: uint32): uint32 {
    if (arms <= 256) return 1;
    return arms <= 65536 ? 2 : 4;
}

function nameOf(shape: Shape): string {
    if (is<FunctionShape>(shape)) return "Callable";
    if (is<ResourceShape>(shape)) return shape.library.name;
    if (is<ListShape>(shape)) return "List";
    if (is<HandleShape>(shape)) return "Object";
    if (is<MapShape>(shape)) return shape.value === null ? "Set" : "Map";
    return is<PlainShape>(shape) ? shape.name : "Interface";
}

function joined(left: uint32, right: uint32): uint32 | MemoryProblem {
    return left > largest - right ? new TooLarge() : left + right;
}

// The types that a `Mutex` contains, as bytes without gaps.
export class SharedMemory {
    // One more than the size, or zero.
    private sizes: Uint32Vector;
    // By type of `Mutex`.
    private problems: List<MemoryProblem | null>;

    constructor(program: Program, shapes: Shapes) {
        this.sizes = zeros(program.types.count());
        this.problems = createList<MemoryProblem | null>();
        for (let position: uint32 = 0; position < program.types.count(); position += 1) {
            const type = new Id<TypeRow>(position);
            appendRow<MemoryProblem | null>(this.problems, null);
            const payload = shapes.closed(type) ? locked(shapes.at(type), libraryMutex) : null;
            if (payload === null) continue;
            const size = this.measure(program, shapes, payload, 0);
            if (!is<uint32>(size)) replaceRow<MemoryProblem | null>(this.problems, position, size);
        }
    }

    // Why this type of `Mutex` cannot be used, or null.
    problem(mutex: TypeId): MemoryProblem | null { return rowAt(this.problems, mutex.position); }

    // The size of a type inside a `Mutex` without a problem.
    size(type: TypeId): uint32 { return this.sizes.at(type.position) - 1; }

    private measure(this: mut<SharedMemory>, program: Program, shapes: Shapes, type: TypeId, depth: uint32): uint32 | MemoryProblem {
        const known = this.sizes.at(type.position);
        if (known !== 0) return known - 1;
        if (depth === deepest) return new Endless();
        // A class that no function of the program uses.
        if (!shapes.closed(type)) return new Unstored("Class");
        const shape = shapes.at(type);
        let size: uint32 | MemoryProblem = 0;
        if (is<NumberShape>(shape)) size = width(shape.domain) / 8;
        else if (is<ClassShape>(shape)) size = this.fields(program, shapes, shape, depth);
        else if (is<ArrayShape>(shape)) size = this.elements(program, shapes, shape, depth);
        else if (is<UnionShape>(shape)) size = this.arms(program, shapes, type, depth);
        else size = plain(shape);
        if (is<uint32>(size)) this.sizes.replace(type.position, size + 1);
        return size;
    }

    private fields(this: mut<SharedMemory>, program: Program, shapes: Shapes, shape: ClassShape, depth: uint32): uint32 | MemoryProblem {
        let total: uint32 = 0;
        for (let position: uint32 = 0; position < shape.layout.fields.count; position += 1) {
            const field = program.rows.fields.at(program.rows.pool.at(shape.layout.fields, position));
            if (!field.content.owned()) return new HoldsLoan();
            const size = this.measure(program, shapes, field.type, depth + 1);
            if (!is<uint32>(size)) return size;
            const next = joined(total, size);
            if (!is<uint32>(next)) return next;
            total = next;
        }
        return total;
    }

    private elements(this: mut<SharedMemory>, program: Program, shapes: Shapes, shape: ArrayShape, depth: uint32): uint32 | MemoryProblem {
        const count = shape.length;
        if (count === 0) return 0;
        const size = this.measure(program, shapes, shape.element, depth + 1);
        if (!is<uint32>(size)) return size;
        return size > largest / count ? new TooLarge() : size * count;
    }

    private arms(this: mut<SharedMemory>, program: Program, shapes: Shapes, type: TypeId, depth: uint32): uint32 | MemoryProblem {
        const count = program.types.alternativeCount(type);
        let widest: uint32 = 0;
        for (let position: uint32 = 0; position < count; position += 1) {
            const size = this.measure(program, shapes, program.types.alternative(type, position), depth + 1);
            if (!is<uint32>(size)) return size;
            if (size > widest) widest = size;
        }
        return joined(widest, armBytes(count));
    }
}

function locked(shape: Shape, library: Library): TypeId | null {
    return is<ResourceShape>(shape) && shape.library.same(library) ? shape.payload : null;
}

function plain(shape: Shape): uint32 | MemoryProblem {
    if (!is<PlainShape>(shape) || shape.form.same(formString) || shape.form.same(formObject)) return new Unstored(nameOf(shape));
    if (shape.form.same(formNull)) return 0;
    return shape.form.same(formNumber) ? 4 : 1;
}
