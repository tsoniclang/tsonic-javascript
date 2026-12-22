import { readFile, stat } from "node:fs/promises";
import { ExternalModule, ExternalOperation, ExternalParameter, type CheckedProgram,
    type DeclarationRef, type ModuleKey } from "@tsonic/host";
import type { Read } from "@tsonic/host";
import { JavaScriptBinding, LoadingEvidence } from "./platform/defaults.js";

function read<Value>(result: Read<Value>): Value {
    if (!result.ok()) throw new Error("Inconsistent checked reference " + result.issue().code());
    return result.value();
}

type Key = (path: string) => ModuleKey;

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value: unknown, name: string): unknown {
    if (!record(value) || !Object.hasOwn(value, name)) {
        throw new Error("Missing manifest field " + name);
    }
    return value[name];
}

function text(value: unknown, name: string): string {
    const result = field(value, name);
    if (typeof result !== "string") throw new Error("Expected text for " + name);
    return result;
}

function flag(value: unknown, name: string): boolean {
    const result = field(value, name);
    if (typeof result !== "boolean") throw new Error("Expected boolean for " + name);
    return result;
}

function choice<Value extends string>(value: unknown, name: string, ...choices: Value[]): Value {
    const input = text(value, name);
    for (const option of choices) if (option === input) return option;
    throw new Error("Invalid " + name + " in manifest");
}

function start(value: unknown): number {
    const position = field(value, "start");
    if (typeof position !== "number" || !Number.isInteger(position) || position < 0 || position > 0xffffffff) {
        throw new Error("Expected a zero-based UTF-16 start position");
    }
    return position;
}

function obligation(value: unknown): string | null {
    const result = field(value, "obligation");
    if (result === null || typeof result === "string") return result;
    throw new Error("Expected obligation text or null");
}

function rows(value: unknown, name: string): readonly unknown[] {
    const values = field(value, name);
    if (!Array.isArray(values)) throw new Error("Expected a list for " + name);
    return values;
}

async function manifest(path: string, name: string, limit: number): Promise<readonly unknown[]> {
    const info = await stat(path);
    if (!info.isFile() || info.size > limit) throw new Error("Invalid or oversized manifest " + path);
    const bytes = await readFile(path);
    if (bytes.length > limit) throw new Error("Oversized manifest " + path);
    const json: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return rows(json, name);
}

function parameter(value: unknown): ExternalParameter {
    return new ExternalParameter(
        choice(value, "normalWrite", "None", "Contents", "Replace"),
        choice(value, "failureWrite", "None", "Contents", "Replace"),
        flag(value, "retained"), choice(value, "callback", "Never", "DuringCall", "Retained"),
        choice(value, "condition", "None", "ExcludeSignedMinimum", "Residual"), obligation(value));
}

function operation(value: unknown): ExternalOperation {
    return new ExternalOperation(start(value), rows(value, "parameters").map(parameter),
        choice(value, "failure", "Never", "MayFail"), choice(value, "affinity", "Independent", "CallingThread"),
        flag(value, "reentrant"), obligation(value));
}

export async function contracts(path: string, key: Key, limit: number): Promise<Map<string, ExternalModule>> {
    return contractModules(await manifest(path, "modules", limit), key);
}

export function contractModules(modules: readonly unknown[], key: Key): Map<string, ExternalModule> {
    const result = new Map<string, ExternalModule>();
    for (const row of modules) {
        const source = key(text(row, "source"));
        if (result.has(source.module())) throw new Error("Duplicate contract module " + source.module());
        result.set(source.module(), new ExternalModule(source, text(row, "revision"), text(row, "text"),
            rows(row, "operations").map(operation)));
    }
    return result;
}

export async function providers(program: CheckedProgram, path: string, key: Key, limit: number): Promise<JavaScriptBinding[]> {
    const index = new Map<string, Map<number, DeclarationRef>>();
    const declarations = program.declarations();
    for (let i = 0; i < declarations.count(); i += 1) {
        const ref = declarations.at(i);
        const declaration = read(program.declaration(ref));
        const contract = declaration.external();
        if (contract === null) continue;
        const source = read(program.source(declaration.module())).key().module();
        let operations = index.get(source);
        if (operations === undefined) {
            operations = new Map();
            index.set(source, operations);
        }
        operations.set(contract.start(), ref);
    }
    const result: JavaScriptBinding[] = [];
    for (const row of await manifest(path, "bindings", limit)) {
        const source = key(text(row, "source")).module();
        const operations = index.get(source);
        const offset = start(row);
        const ref = operations?.get(offset);
        if (ref === undefined) throw new Error("Unknown or repeated external declaration " + source + "@" + offset);
        operations?.delete(offset);
        const evidence = field(row, "evidence");
        const loading = new LoadingEvidence(text(evidence, "artifact"), text(evidence, "dependencyClosure"),
            text(evidence, "importOnlyRun"), flag(evidence, "inert"), choice(evidence, "profile", "Node", "NodeWorker"));
        result.push(new JavaScriptBinding(ref, text(row, "revision"), text(row, "specifier"), text(row, "symbol"),
            loading, choice(row, "convention", "Locations", "Values")));
    }
    return result;
}

export function requiredBinding(program: CheckedProgram, binding: JavaScriptBinding) {
    const declaration = read(program.declaration(binding.declaration));
    const contract = declaration.external();
    if (contract === null) throw new Error("Missing checked external contract");
    const source = read(program.source(declaration.module())).key().module();
    const { revision, specifier, symbol, convention, evidence } = binding;
    return { source, start: contract.start(), revision, specifier, symbol, convention, evidence };
}
