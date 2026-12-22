import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadCompiler } from "@tsonic/host/build";
import { check as project, limits } from "../replay/projects.mjs";

export const reader = await loadCompiler(JSON.parse(await readFile(".temp/reader.json","utf8")));

export function check(files, contracts = [], root = "main.ts") {
    const inputs = Object.entries(files).map(([path, text]) => ({
        key: ["project",path], logical:path, path, bytes:Buffer.from(text).toString("base64"),
        external:contracts.find(m => m.source === path)
    }));
    const result = project(reader,{roots:[["project",root]], inputs, application:true, limits, mappings:[], prelude:true});
    assert.equal(reader.outcomeKind(result), "Accepted");
    return {result, program:reader.checkedProgram(result)};
}

export function calls(program, name) {
    const result = [];
    for (let i = 0; i < reader.nodeCount(program); ++i) {
        const node = reader.nodeAt(program,i);
        for (let j = 0; j < reader.contextCount(program,node); ++j) {
            const entry = reader.sourceCall(program, node, reader.contextAt(program,node,j), name);
            if (entry !== null) result.push({ node, entry });
        }
    }
    return result;
}
