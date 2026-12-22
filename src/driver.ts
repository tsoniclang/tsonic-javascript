#!/usr/bin/env node
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Accepted, checkSource, EvaluationLimits, Invalid, Limited, ModuleKey, ProjectLimits,
    ProjectRoot, SourceInput, SourceProject, type ChargeSite, type Diagnostic, type Location, type Outcome } from "@tsonic/host";
import { emitJavaScript, JavaScriptSelection, NodeESM, type JavaScriptProject } from "./index.js";

const usage = "Usage: tsonic-js [--worker] [--diagnostics COUNT] --out DIR (--app FILE | --library FILE --export NAME ...) [SOURCE ...]";
function projectLimits(count: number): ProjectLimits {
    return new ProjectLimits(4096, 64 * 1024 * 1024, 4_000_000, count, 512, 500_000_000,
        100_000, new EvaluationLimits(10_000_000, 256, 32 * 1024 * 1024));
}

function key(path: string): ModuleKey {
    const local = relative(process.cwd(), resolve(path));
    if (!local || isAbsolute(local) || local.split(sep)[0] === "..") throw new Error("Source outside project: " + path);
    return new ModuleKey("project", local.split(sep).join("/"));
}

function position(site: Diagnostic | Location): string {
    return site.diagnosticPath() + ":" + (site.line() + 1) + ":" + (site.column() + 1);
}

function report(outcome: Outcome): void {
    if (outcome.kind() === Invalid) {
        const issues = outcome.inputIssues();
        for (let i = 0; i < issues.count(); i += 1) {
            const issue = issues.at(i);
            console.error(issue.code(), issue.field(), issue.diagnosticPath() ?? issue.key()?.module() ?? "");
        }
    } else if (outcome.kind() === Limited) {
        const failure = outcome.limit();
        const site = failure.site();
        console.error("Frontend", failure.kind(), "exceeded for", failure.dimension(), "during", site.operation(),
            "used", failure.used(), "requested", failure.requested(), "limit", failure.ceiling());
        for (let current: ChargeSite | null = site; current !== null; current = current.request()) {
            const key = current.key();
            const span = current.span();
            if (key !== null) console.error("  at", key.module() + (span === null ? "" : "@" + span.start()));
        }
    } else {
        const diagnostics = outcome.diagnostics();
        for (let i = 0; i < diagnostics.count(); i += 1) {
            const issue = diagnostics.at(i);
            const parts = [position(issue), issue.code()];
            const spelling = issue.spelling();
            const production = issue.production();
            const expected = issue.expected();
            const actual = issue.actual();
            if (spelling !== null) parts.push(JSON.stringify(spelling));
            if (production !== null) parts.push("in", production);
            if (expected !== null) parts.push("expected", String(expected));
            if (actual !== null) parts.push("found", String(actual));
            console.error(parts.join(" "));
            const related = issue.related();
            for (let n = 0; n < related.count(); n += 1) console.error("  related", position(related.at(n)));
        }
    }
}

async function publish(destination: string, project: JavaScriptProject, worker: boolean): Promise<void> {
    const paths = new Set<string>();
    for (const file of project.files) {
        if (!/^(?:module[0-9]+|start)\.mjs$/.test(file.path) || paths.has(file.path)) {
            throw new Error("Invalid or duplicate ESM output path: " + file.path);
        }
        paths.add(file.path);
    }
    const directory = resolve(destination);
    if (existsSync(directory)) throw new Error("Output path already exists: " + directory);
    await mkdir(dirname(directory), { recursive: true });
    const staging = await mkdtemp(directory + ".tmp-");
    try {
        for (const file of project.files) await writeFile(join(staging, file.path), file.text, { flag: "wx" });
        const entries = project.exports.map(({ module, name, parameters, result }) => ({ module, name, parameters, result }));
        const manifest = { profile: worker ? "NodeWorker" : "Node", launcher: project.launcher, entries };
        await writeFile(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
        await rename(staging, directory);
    } catch (error) {
        await rm(staging, { recursive: true, force: true });
        throw error;
    }
    for (const file of project.files) console.log(join(directory, file.path));
}

async function compile(args: string[]): Promise<void> {
    const worker = args[0] === "--worker";
    let offset = worker ? 1 : 0;
    let count = 200;
    if (args[offset] === "--diagnostics") {
        const value = args[offset + 1];
        if (!value || !/^[1-9][0-9]*$/.test(value) || Number(value) > 0xffffffff) throw new Error(usage);
        count = Number(value);
        offset += 2;
    }
    const limits = projectLimits(count);
    const [out, directory, mode, file, ...sources] = args.slice(offset);
    if (out !== "--out" || !directory || (mode !== "--library" && mode !== "--app") || !file) throw new Error(usage);
    const names: string[] = [];
    while (sources[0] === "--export") {
        const name = sources[1];
        if (!name || mode !== "--library") throw new Error(usage);
        names.push(name);
        sources.splice(0, 2);
    }
    if (mode === "--library" && !names.length) throw new Error(usage);
    const entry = key(file);
    const root = mode === "--app" ? ProjectRoot.application(entry) : ProjectRoot.library([entry]);
    const inputs: SourceInput[] = [];
    let remaining = limits.bytes();
    if (sources.length >= limits.modules()) throw new Error("Too many source modules");
    for (const path of [file, ...sources]) {
        const identity = key(path);
        const info = await stat(path);
        if (!info.isFile() || info.size > remaining) throw new Error("Invalid or oversized source: " + path);
        const bytes = await readFile(path);
        remaining -= bytes.length;
        if (remaining < 0) throw new Error("Source byte limit exceeded");
        inputs.push(new SourceInput(identity, identity.module(), path, bytes));
    }
    const outcome = checkSource(new SourceProject(root, inputs, [], limits, true));
    if (outcome.kind() !== Accepted) {
        report(outcome);
        process.exitCode = 1;
        return;
    }
    const program = outcome.program();
    const selections = names.map(name => new JavaScriptSelection(program.root().libraryModule(0), name));
    const emission = emitJavaScript(program, new NodeESM([], [], worker, selections));
    if (emission.diagnostic !== null) {
        const { code, message, span } = emission.diagnostic;
        console.error(span === null ? "" : span.key().module() + "@" + span.start(), code, message);
        process.exitCode = 1;
        return;
    }
    if (!emission.project) throw new Error("Missing emission result");
    await publish(directory, emission.project, worker);
}

compile(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
