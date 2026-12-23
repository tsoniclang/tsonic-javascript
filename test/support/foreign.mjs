import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compile, execute, sandbox, write } from "./project.mjs";

const source = "foreign.ts";
const revision = "native-1";
export const input = { normalWrite:"None", failureWrite:"None", retained:false, callback:"Never", condition:"None", obligation:null };

function digest(data) { return createHash("sha256").update(data).digest("hex"); }

// Only reviewed test implementations are loaded here. Each fixture lists
// its complete concrete dependencies, including native artifacts.
function identity(cwd, dependencies) {
    const files = ["provider.mjs", ...dependencies].map(file => [file,digest(readFileSync(join(cwd,file)))]);
    const runtime = [process.version, process.platform, process.arch, process.versions.napi];
    return { artifact:files[0][1], dependencyClosure:digest(JSON.stringify([files,runtime])) };
}

export function qualify(cwd, provider, operations, dependencies = []) {
    write(cwd,"provider.mjs",provider);
    const before = identity(cwd, dependencies);
    const abi = operations.map(({name,arity}) => [name,arity]);
    for (const code of ['import * as api from "./provider.mjs";', 'const api = await import("./provider.mjs");']) {
        const result = execute(cwd, code + `
            import assert from "node:assert/strict";
            for (const [name,arity] of ${JSON.stringify(abi)}) {
                assert.equal(typeof api[name],"function");
                assert.equal(api[name].length,arity);
            }
        `);
        assert.equal(result.stdout,"","provider import produced output");
    }
    assert.deepEqual(identity(cwd,dependencies),before);
    return {...before, profile:"Node", inert:true,
        importOnlyRun:"static+dynamic/"+process.version+"/"+before.dependencyClosure+"/"+digest(JSON.stringify(abi))};
}

export function foreign(program, names, operations, options = {}) {
    const text = (options.header ?? "") + operations.map(row=>"export declare function " + row.declaration + ";\n").join("");
    const files = { [source]:text, "main.ts":program };
    const cwd = sandbox(files);
    const contracts = [{source, revision, text, operations:operations.map(row=>({
        start:text.indexOf("export declare function "+row.name+"("), parameters:row.parameters,
        failure:row.failure ?? "Never", affinity:"Independent", reentrant:row.reentrant ?? false, obligation:null,
    }))}];
    const dependencies = options.prepare?.(cwd) ?? [];
    const proof = options.provider ? qualify(cwd,options.provider,operations,dependencies) : null;
    const evidence = proof && {...proof,...options.evidence};
    const bindings = evidence ? operations.map((row,i)=>({
        source, start:contracts[0].operations[i].start, revision:options.revision ?? revision,
        specifier:"../provider.mjs",symbol:row.name,convention:options.convention ?? row.convention ?? "Values",evidence,
    })) : [];
    if (proof) assert.deepEqual(identity(cwd,dependencies),{artifact:proof.artifact,dependencyClosure:proof.dependencyClosure});
    return compile(files, {cwd, names, contracts, bindings, reject:options.reject});
}
