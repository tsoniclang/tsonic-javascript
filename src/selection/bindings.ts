import type { IdList } from "@base/id-list";
import { type Uint32Vector, zeros } from "@base/uint32-vector";
import type { ExternalId, ExternalKey } from "@core/key";
import type { Origin } from "@core/origin";
import { appendRow, createList, type List, rowAt, rowCount } from "@platform/list";
import { scalarAt, unitLength } from "@platform/strings";
import type { External } from "@program/boundary";
import type { Program } from "@program/program";
import { type ImplicitlyCopyable, move, type owned, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { concat } from "../platform/format.js";
import { codeProvider, JavaScriptDiagnostic, siteOf } from "./diagnostic.js";

// Where the output runs: on the main thread or in a worker.
class Profile implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
    same(other: Profile): boolean { return this.label === other.label; }
}

// Whether the function gets loans for change as a base and a key.
class Convention implements ImplicitlyCopyable {
    readonly label: string;

    constructor(label: string) { this.label = label; }
    same(other: Convention): boolean { return this.label === other.label; }
}

export type { Convention, Profile };

export const profileMain = new Profile("Node");
export const profileWorker = new Profile("NodeWorker");
export const conventionValues = new Convention("Values");
export const conventionLocations = new Convention("Locations");

// Covers the implementation and everything that is loaded with it.
export class LoadingEvidence implements ImplicitlyCopyable {
    readonly artifact: string;
    readonly dependencyClosure: string;
    readonly importOnlyRun: string;
    readonly inert: boolean;
    readonly profile: Profile;

    constructor(artifact: string, dependencyClosure: string, importOnlyRun: string, inert: boolean, profile: Profile) {
        this.artifact = artifact;
        this.dependencyClosure = dependencyClosure;
        this.importOnlyRun = importOnlyRun;
        this.inert = inert;
        this.profile = profile;
    }

    complete(): boolean {
        return this.inert && !blank(this.artifact) && !blank(this.dependencyClosure) && !blank(this.importOnlyRun);
    }
}

// A function that a module of the platform exports. The specifier is the one that an output module uses.
export class ProviderFunction implements ImplicitlyCopyable {
    readonly specifier: string;
    readonly symbol: string;
    readonly convention: Convention;

    constructor(specifier: string, symbol: string, convention: Convention) {
        this.specifier = specifier;
        this.symbol = symbol;
        this.convention = convention;
    }
}

// An external declaration and the function that implements this revision of its contract.
export class ExternalBinding implements ImplicitlyCopyable {
    readonly external: ExternalId;
    readonly revision: string;
    readonly target: ProviderFunction;
    readonly evidence: LoadingEvidence;

    constructor(external: ExternalId, revision: string, target: ProviderFunction, evidence: LoadingEvidence) {
        this.external = external;
        this.revision = revision;
        this.target = target;
        this.evidence = evidence;
    }
}

// The white space and line ends of ECMAScript.
function space(scalar: uint32): boolean {
    return (scalar >= 9 && scalar <= 13) || scalar === 0x20 || scalar === 0xa0 || scalar === 0x1680
        || (scalar >= 0x2000 && scalar <= 0x200a) || scalar === 0x2028 || scalar === 0x2029
        || scalar === 0x202f || scalar === 0x205f || scalar === 0x3000 || scalar === 0xfeff;
}

function blank(text: string): boolean {
    const length = unitLength(text);
    for (let offset: uint32 = 0; offset < length; offset += 1) {
        const scalar = scalarAt(text, offset);
        if (scalar === null || !space(scalar)) return false;
    }
    return true;
}

// How many of the inputs and the result are loans for change.
export function places(program: Program, external: External): uint32 {
    const signature = external.signature;
    let result: uint32 = signature.content.mutable() ? 1 : 0;
    for (let position: uint32 = 0; position < signature.inputs.count; position += 1) {
        if (program.rows.inputs.at(program.rows.pool.at(signature.inputs, position)).content.mutable()) result += 1;
    }
    return result;
}

// What is wrong with a binding of the right revision, or null.
function problem(program: Program, external: External, binding: ExternalBinding, profile: Profile): string | null {
    const name = external.name;
    if (places(program, external) !== 0 && !binding.target.convention.same(conventionLocations)) {
        return concat("Mutable operation requires a Locations binding for ", name);
    }
    const evidence = binding.evidence;
    if (!evidence.profile.same(profile)) return concat(concat("Missing ", profile.label), concat(" loading evidence for ", name));
    if (evidence.complete() && !blank(binding.target.symbol) && !blank(binding.target.specifier)) return null;
    return concat("Incomplete Node loading evidence for ", name);
}

// The external functions that the output uses, in the order of their first use, each with its binding.
export class Bindings {
    readonly rows: List<ExternalBinding>;
    // By external function: the position of its row plus one.
    private readonly positions: Uint32Vector;

    constructor(rows: owned<List<ExternalBinding>>, externals: uint32) {
        let positions = zeros(externals);
        for (let position: uint32 = 0; position < rowCount(rows); position += 1) {
            positions.replace(rowAt(rows, position).external.position, position + 1);
        }
        this.positions = move(positions);
        this.rows = move(rows);
    }

    at(external: ExternalId): ProviderFunction {
        const position = this.positions.at(external.position);
        if (position === 0) throw new Error("An external function that was not found before");
        return rowAt(this.rows, position - 1).target;
    }
}

// The bindings of the caller by external function.
class Supply {
    // The position of the first one plus one.
    first: Uint32Vector;
    repeated: Uint32Vector;

    constructor(supplied: List<ExternalBinding>, externals: uint32) {
        this.first = zeros(externals);
        this.repeated = zeros(externals);
        for (let position: uint32 = 0; position < rowCount(supplied); position += 1) {
            const external = rowAt(supplied, position).external.position;
            // A function that this program does not have needs no binding.
            if (external >= externals) continue;
            if (this.first.at(external) === 0) this.first.replace(external, position + 1);
            else this.repeated.replace(external, 1);
        }
    }
}

// The binding of every external function that is used. `origins` has the first use of each.
export function selectBindings(program: Program, used: IdList<ExternalKey>, origins: List<Origin>, supplied: List<ExternalBinding>,
    profile: Profile): Bindings | JavaScriptDiagnostic {
    const count = program.rows.externals.count();
    const supply = new Supply(supplied, count);
    let rows = createList<ExternalBinding>();
    for (let position: uint32 = 0; position < used.count(); position += 1) {
        const id = used.at(position);
        const external = program.rows.externals.at(id);
        const found = supply.first.at(id.position);
        const binding = found === 0 ? null : rowAt(supplied, found - 1);
        const revision = external.rules.revision;
        let message: string | null = null;
        if (supply.repeated.at(id.position) !== 0) message = concat("Duplicate binding for ", external.name);
        else if (binding === null || binding.revision !== revision) {
            message = concat(concat("Expected a binding for ", external.name), concat(" at ", revision));
        } else {
            message = problem(program, external, binding, profile);
            appendRow(rows, binding);
        }
        if (message !== null) return new JavaScriptDiagnostic(codeProvider, message, siteOf(program, rowAt(origins, position)));
    }
    return new Bindings(move(rows), count);
}
