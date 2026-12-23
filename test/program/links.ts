import { Id } from "@base/id";
import type { InstanceKey } from "@core/key";
import { appendRow, createList, type List } from "@platform/list";
import type { Program } from "@program/program";
import { is, move, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { type ExternalBinding, profileWorker, selectBindings } from "../../src/selection/bindings.js";
import { JavaScriptDiagnostic } from "../../src/selection/diagnostic.js";
import { ExportedNames, Publication } from "../../src/selection/exports.js";
import { Links } from "../../src/selection/links.js";
import { OutputModules } from "../../src/selection/modules.js";
import { Reach } from "../../src/selection/reach.js";

// The output modules of a test program. Each function is exported under its name, the first one of several with one name.
export function connect(program: Program, supplied: List<ExternalBinding>): Links {
    let publications = createList<Publication>();
    let names = new ExportedNames();
    for (let position: uint32 = 0; position < program.rows.instances.count(); position += 1) {
        const id = new Id<InstanceKey>(position);
        const instance = program.rows.instances.at(id);
        if (names.take(instance.module, instance.name)) appendRow(publications, new Publication(instance.module, instance.name, id));
    }
    const reach = new Reach(program, publications);
    const bindings = selectBindings(program, reach.externals, reach.origins, supplied, profileWorker);
    if (is<JavaScriptDiagnostic>(bindings)) throw new Error(bindings.message);
    const modules = new OutputModules(program, publications, reach);
    return new Links(program, publications, reach, move(modules), move(bindings));
}
