import type { Id } from "@base/id";
import type { ImplicitlyCopyable } from "tsonic/core";
import type { Binding } from "./binding.js";
import type { Expression } from "./expression.js";
import type { Routine, RoutineForm } from "./routine.js";

export class Import implements ImplicitlyCopyable {
    readonly specifier: string;
    readonly name: string;
    readonly binding: Id<Binding>;

    constructor(specifier: string, name: string, binding: Id<Binding>) {
        this.specifier = specifier;
        this.name = name;
        this.binding = binding;
    }
}

// The exported name is fixed by the project. The name inside the module can differ.
export class Export implements ImplicitlyCopyable {
    readonly binding: Id<Binding>;
    readonly name: string;

    constructor(binding: Id<Binding>, name: string) {
        this.binding = binding;
        this.name = name;
    }
}

export class Reexport implements ImplicitlyCopyable {
    readonly specifier: string;
    readonly name: string;
    readonly exported: string;

    constructor(specifier: string, name: string, exported: string) {
        this.specifier = specifier;
        this.name = name;
        this.exported = exported;
    }
}

export class FunctionItem implements ImplicitlyCopyable {
    readonly binding: Id<Binding>;
    readonly form: RoutineForm;
    readonly routine: Routine;

    constructor(binding: Id<Binding>, form: RoutineForm, routine: Routine) {
        this.binding = binding;
        this.form = form;
        this.routine = routine;
    }
}

export class ConstantItem implements ImplicitlyCopyable {
    readonly binding: Id<Binding>;
    readonly value: Id<Expression>;

    constructor(binding: Id<Binding>, value: Id<Expression>) {
        this.binding = binding;
        this.value = value;
    }
}

// Runs when the module is loaded. Only a launcher uses it. If it waits, loading ends when the promise does.
export class StartItem implements ImplicitlyCopyable {
    readonly value: Id<Expression>;
    readonly waits: boolean;

    constructor(value: Id<Expression>, waits: boolean) {
        this.value = value;
        this.waits = waits;
    }
}

export type ModuleItem = Import | Export | Reexport | FunctionItem | ConstantItem | StartItem;
