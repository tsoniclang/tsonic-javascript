import assert from "node:assert/strict";
import { compile, execute, sandbox } from "./project.mjs";
import { qualify } from "./recorder.mjs";

// This provider only appends to its own private process-local log.
// No output or callbacks are needed to observe interleaved cleanup.
export function traced(definitions, names, body, options = {}) {
    const source = "events.ts";
    const text = "export declare function note(code: int32): void;\n";
    const revision = "trace-1";
    const files = {
        [source]: text,
        "main.ts": 'import { note } from "./events.js";\n' + definitions,
    };
    const cwd = sandbox(files);
    const worker = options.worker ?? false;
    const evidence = qualify(cwd, options.recorder ?? `
        export const log = [];
        export function note(code) { log.push(code); }
    `, worker);
    const parameters = [{
        normalWrite: "None", failureWrite: "None", retained: false,
        callback: "Never", condition: "None", obligation: null,
    }];
    const operations = [{
        start: 0, parameters, failure: "Never", affinity: "Independent", reentrant: false, obligation: null,
    }];
    const bindings = [{
        source, start: 0, revision, specifier: "../events.mjs", symbol: "note", convention: "Values", evidence,
    }];
    const output = compile(files, { ...options, cwd, names, bindings, contracts: [{ source, text, revision, operations }] });
    if (options.reject) return;
    const path = "./out/" + output.manifest.entries[0].module;
    const script = `
        import assert from "node:assert/strict";
        import { log } from "./events.mjs";
        import * as api from "${path}";
        assert.deepEqual(log, []);
        function events(...expected) { assert.deepEqual(log.splice(0), expected); }
        ${body}
        assert.deepEqual(log, []);
    `;
    assert.equal(execute(cwd, script, worker).stdout, "");
    return output;
}
