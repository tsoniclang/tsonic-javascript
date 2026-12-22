import type { Id } from "@base/id";
import type { List } from "@platform/list";
import type { Entry } from "@program/boundary";
import type { ModuleId } from "@source/project";
import { type ImplicitlyCopyable, move, type owned } from "tsonic/core";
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
    readonly exports: List<ExportChoice>;
    readonly bindings: List<ExternalBinding>;
    readonly profile: Profile;

    constructor(exports: owned<List<ExportChoice>>, bindings: owned<List<ExternalBinding>>, profile: Profile) {
        this.exports = move(exports);
        this.bindings = move(bindings);
        this.profile = profile;
    }
}
