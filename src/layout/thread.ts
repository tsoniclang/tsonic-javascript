import { Graph } from "@base/graph";
import { Id } from "@base/id";
import { type Uint32Vector, zeros } from "@base/uint32-vector";
import { libraryAtomic, libraryMutex, libraryShared, libraryWeak } from "@names/standard";
import type { Program } from "@program/program";
import type { TypeId, TypeRow } from "@types/type-rows";
import { type ImplicitlyCopyable, is, type mut, type uint32 } from "@platform/core";
import { ArrayShape, ObjectShape, FunctionShape, HandleShape, ListShape, MapShape, ResourceShape, type Shapes, UnionShape, ViewShape } from "./shape.js";

class Counting implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
    same(other: Counting): boolean { return this.label === other.label; }
}

export type { Counting };

// The program has one thread.
export const countingSimple = new Counting("simple");
// The value cannot be in two threads, so its handle must stay in this one.
export const countingLocal = new Counting("local");
// Each thread has a copy of the value, and the count is in shared memory.
export const countingAcross = new Counting("across");

// Decides how the owners of a `Shared` are counted.
export class Threads {
    private readonly worker: boolean;
    // Types whose values cannot be copied to another thread without a difference that a program can see.
    private bound: Uint32Vector;

    constructor(program: Program, shapes: Shapes, worker: boolean) {
        const count = program.types.count();
        this.worker = worker;
        this.bound = zeros(count);
        if (!worker) return;
        // From a type to those that contain it.
        let around = new Graph(count);
        for (let position: uint32 = 0; position < count; position += 1) {
            const type = new Id<TypeRow>(position);
            if (shapes.closed(type)) this.type(program, shapes, around, type);
        }
        around.spread(this.bound);
    }

    counting(payload: TypeId): Counting {
        if (!this.worker) return countingSimple;
        return this.bound.at(payload.position) === 0 ? countingAcross : countingLocal;
    }

    private type(this: mut<Threads>, program: Program, shapes: Shapes, around: mut<Graph>, type: TypeId): void {
        const shape = shapes.at(type);
        if (is<ArrayShape>(shape)) around.connect(shape.element.position, type.position);
        else if (is<ListShape>(shape)) around.connect(shape.element.position, type.position);
        else if (is<MapShape>(shape)) {
            const value = shape.value;
            if (value !== null) around.connect(value.position, type.position);
        }
        else if (is<ObjectShape>(shape)) this.fields(program, around, shape, type);
        else if (is<UnionShape>(shape)) {
            for (let position: uint32 = 0; position < shape.count; position += 1) {
                around.connect(program.types.alternative(type, position).position, type.position);
            }
        } else if (is<ResourceShape>(shape)) this.resource(around, shape, type);
        else if (is<FunctionShape | ViewShape | HandleShape>(shape)) this.bound.replace(type.position, 1);
    }

    // The state of an `Atomic` or a `Mutex` is in shared memory already.
    private resource(this: mut<Threads>, around: mut<Graph>, shape: ResourceShape, type: TypeId): void {
        const library = shape.library;
        if (library.same(libraryAtomic) || library.same(libraryMutex)) return;
        const payload = shape.payload;
        if (payload !== null && (library.same(libraryShared) || library.same(libraryWeak))) around.connect(payload.position, type.position);
        else this.bound.replace(type.position, 1);
    }

    // The identity of a `@reference` class would be lost, and so would a loan in a field.
    private fields(this: mut<Threads>, program: Program, around: mut<Graph>, shape: ObjectShape, type: TypeId): void {
        const form = shape.form;
        if (form !== null && form.reference) this.bound.replace(type.position, 1);
        const fields = shape.fields;
        for (let position: uint32 = 0; position < fields.count; position += 1) {
            const field = program.rows.fields.at(program.rows.pool.at(fields, position));
            if (field.content.owned()) around.connect(field.type.position, type.position);
            else this.bound.replace(type.position, 1);
        }
    }
}
