import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, observe } from "./projects.mjs";

// Sort by input identity, independent of the order of test processes.
export function sources(api, directory, output) {
    const inputs=new Map();
    const add=text=>inputs.set(createHash("sha256").update(text).digest("hex"),text);
    for(const file of readdirSync(directory)) {
        if (!file.endsWith(".jsonl")) continue;
        for(const row of readFileSync(join(directory,file),"utf8").trimEnd().split("\n")) add(row);
    }
    const counts={};
    const dimensions=new Set();
    for(const id of [...inputs.keys()].sort()) {
        const result=check(api,JSON.parse(inputs.get(id)));
        const answer=observe(api,result);
        const kind=answer.kind;
        counts[kind]=(counts[kind]??0)+1;
        if (kind==="Limited") dimensions.add(answer.dimension);
        const line=JSON.stringify([id,answer])+"\n";
        writeFileSync(join(output,"source-"+id.slice(0,2)+".jsonl"),line,{flag:"a"});
    }
    console.log("Source outcomes",JSON.stringify(counts),"limited dimensions",dimensions.size);
    assert.deepEqual(Object.keys(counts).sort(),["Accepted","Invalid","Limited","Rejected"]);
    assert.equal(dimensions.size,10);
}
