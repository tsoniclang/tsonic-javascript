import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { compile, execute, sandbox, write } from "./project.mjs";

export function fixture(file) {
    return readFileSync(new URL("../f03/" + file, import.meta.url), "utf8");
}

export function sources() {
    return Object.fromEntries(["main.ts", "events.ts", "fixtures.ts", "samples.ts"].map(name => [name, fixture(name)]));
}

export function observationContract(text) {
    const input = {
        normalWrite: "None", failureWrite: "None", retained: false,
        callback: "Never", condition: "None", obligation: null,
    };
    const operation = (name, parameters, failure) => ({
        start: text.indexOf("export declare function " + name + "("),
        parameters, failure, affinity: "Independent", reentrant: false, obligation: null,
    });
    return {
        source: "events.ts", revision: "events-1", text,
        operations: [operation("observe", [input, input, input, input], "MayFail"), operation("closed", [], "Never")],
    };
}

// These fixtures have no file dependencies. Qualify the selected bytes before
// handing the driver the binding. The worker variant refuses main-thread load.
export function qualify(cwd, text, worker) {
    write(cwd, "events.mjs", text);
    assert.equal(execute(cwd, 'import "./events.mjs";', worker).stdout, "");
    assert.equal(execute(cwd, 'await import("./events.mjs");', worker).stdout, "");
    const artifact = createHash("sha256").update(text).digest("hex");
    const profile = worker ? "NodeWorker" : "Node";
    return {
        artifact, dependencyClosure: artifact + "@" + process.version,
        importOnlyRun: profile + "/" + process.version + "/static+dynamic/" + artifact,
        inert: true, profile,
    };
}

export function application(files = sources(), options = {}) {
    const { worker = false, profileWorker = worker, missing, stale, ...rest } = options;
    const contract = observationContract(files["events.ts"]);
    const cwd = sandbox(files);
    const preamble = profileWorker
        ? 'import { isMainThread } from "node:worker_threads";\nif (isMainThread) throw new Error("worker only");\n'
        : "";
    const evidence = qualify(cwd, preamble + fixture("events.mjs"), profileWorker);
    const bindings = contract.operations.map(({ start }, i) => ({
        source: contract.source, start, revision: stale ? "events-0" : contract.revision,
        specifier: "../events.mjs", symbol: i === 0 ? "observe" : "closed", convention: "Values", evidence,
    }));
    return compile(files, { cwd, worker, contracts: [contract], bindings: missing ? undefined : bindings, ...rest });
}
