import type { Id } from "@base/id";
import { appendRow, createList, type List } from "@platform/list";
import type { Entry } from "@program/boundary";
import type { ModuleId } from "@source/project";
import type { ImplicitlyCopyable, mut } from "@platform/core";
import type { ExternalBinding, Profile } from "./bindings.js";

// The function that a root exports under this name. There must be exactly one.
export class ExportName implements ImplicitlyCopyable {
    readonly root: ModuleId;
    readonly name: string;

    constructor(root: ModuleId, name: string) {
        this.root = root;
        this.name = name;
    }
}

// An entry selects one of several functions that have the same exported name.
export type ExportChoice = ExportName | Id<Entry>;

// What the caller selects. For an application the list of exports is empty.
export class JavaScriptOptions {
    exports: List<ExportChoice>;
    bindings: List<ExternalBinding>;
    readonly profile: Profile;

    constructor(profile: Profile) {
        this.exports = createList<ExportChoice>();
        this.bindings = createList<ExternalBinding>();
        this.profile = profile;
    }

    select(this: mut<JavaScriptOptions>, choice: ExportChoice): void { appendRow(this.exports, choice); }
    bind(this: mut<JavaScriptOptions>, binding: ExternalBinding): void { appendRow(this.bindings, binding); }
}
