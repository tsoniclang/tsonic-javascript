import type { Id } from "@base/id";
import type { Slot } from "@core/slot";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import type { Program } from "@program/program";
import { move, type owned, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import type { Layout } from "../layout/layout.js";
import type { ExternalBinding, LoadingEvidence } from "./bindings.js";
import { SourceSite } from "./diagnostic.js";
import type { Publication } from "./exports.js";
import type { Links } from "./links.js";

// The rows of `manifest.json`. The names and the order of the fields are those of the file.

// `Direct` or `Location` for each input and the result.
export class JavaScriptExport {
    readonly module: string;
    readonly name: string;
    readonly parameters: List<string>;
    readonly result: string;

    constructor(module: string, name: string, parameters: owned<List<string>>, result: string) {
        this.module = module;
        this.name = name;
        this.parameters = move(parameters);
        this.result = result;
    }
}

export class BindingEvidence {
    readonly artifact: string;
    readonly dependencyClosure: string;
    readonly importOnlyRun: string;
    readonly inert: boolean;
    readonly profile: string;

    constructor(evidence: LoadingEvidence) {
        this.artifact = evidence.artifact;
        this.dependencyClosure = evidence.dependencyClosure;
        this.importOnlyRun = evidence.importOnlyRun;
        this.inert = evidence.inert;
        this.profile = evidence.profile.label;
    }
}

export class JavaScriptBinding {
    readonly source: string;
    readonly start: uint32;
    readonly revision: string;
    readonly specifier: string;
    readonly symbol: string;
    readonly convention: string;
    readonly evidence: BindingEvidence;

    constructor(site: SourceSite, binding: ExternalBinding) {
        this.source = site.source;
        this.start = site.start;
        this.revision = binding.revision;
        this.specifier = binding.target.specifier;
        this.symbol = binding.target.symbol;
        this.convention = binding.target.convention.label;
        this.evidence = new BindingEvidence(binding.evidence);
    }
}

// A caller outside the program passes base and key for a loan with an address.
function passing(layout: Layout, body: uint32, slot: Id<Slot>, loan: boolean): string {
    return loan && layout.loans.addressed(layout.loans.slot(body, slot)) ? "Location" : "Direct";
}

function describe(program: Program, layout: Layout, links: Links, row: Publication): JavaScriptExport {
    const instance = program.rows.instances.at(row.instance);
    const body = layout.bodies.instance(row.instance);
    let parameters = createList<string>();
    const count = instance.signature.inputs.count;
    for (let position: uint32 = 0; position < count; position += 1) {
        const input = program.rows.inputs.at(program.rows.pool.at(instance.signature.inputs, position));
        const slot = instance.code.body.rows.pool.at(instance.code.body.inputs, position);
        appendRow(parameters, passing(layout, body, slot, input.content.mutable()));
    }
    const slot = instance.code.body.result;
    const loan = instance.signature.content.mutable();
    if (loan && slot === null) throw new Error("A returned loan without a slot");
    const result = slot === null ? "Direct" : passing(layout, body, slot, loan);
    return new JavaScriptExport(links.modules.path(row.module), row.name, move(parameters), result);
}

export function exportRows(program: Program, layout: Layout, links: Links, publications: List<Publication>): List<JavaScriptExport> {
    let rows = createList<JavaScriptExport>();
    for (let position: uint32 = 0; position < rowCount(publications); position += 1) {
        appendRow(rows, describe(program, layout, links, rowAt(publications, position)));
    }
    return move(rows);
}

export function bindingRows(program: Program, bindings: List<ExternalBinding>): List<JavaScriptBinding> {
    let rows = createList<JavaScriptBinding>();
    for (let position: uint32 = 0; position < rowCount(bindings); position += 1) {
        const binding = rowAt(bindings, position);
        const external = program.rows.externals.at(binding.external);
        const site = new SourceSite(program.rows.modules.at(external.module).name, external.rules.start);
        appendRow(rows, new JavaScriptBinding(site, binding));
    }
    return move(rows);
}
