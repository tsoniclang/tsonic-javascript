import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { publish } from "../../dist/publish.js";
import { check, emit, limits, observe } from "./projects.mjs";

function application(directory, row) {
    const key=file=>["project",file];
    const inputs=row.files.map(file=>({
        key:key(file),logical:file,path:file,bytes:readFileSync(join(directory,file)).toString("base64"),
        external:row.contracts?.find(m=>m.source===file),
    }));
    return {inputs,application:!row.names,prelude:true,mappings:[],limits,roots:[key(row.root)]};
}

function coverage(cwd,directory) {
    const found=[];
    const prefix=pathToFileURL(join(cwd,"out","module")).href;
    for (const file of readdirSync(directory)) {
        const data=JSON.parse(readFileSync(join(directory,file),"utf8"));
        for (const unit of data.result) if (unit.url.startsWith(prefix)) found.push(...unit.functions);
    }
    for (const [name,count] of [["main",1],["readSamples",2],["read",8]]) {
        assert.equal(found.filter(fn=>fn.functionName===name).reduce((n,fn)=>n+fn.ranges[0].count,0),count);
    }
}

function execute(cwd,row,index) {
    const env={FAIL_OBSERVATION:"0",...row.env};
    if(row.coverage) env.NODE_V8_COVERAGE=join(cwd,"counts-"+index);
    const run=spawnSync(process.execPath,["--no-global-search-paths","--no-experimental-strip-types",...row.args],
        {cwd,env,encoding:"utf8",timeout:15000});
    assert.ifError(run.error);
    assert.equal(run.status,row.status,run.stderr);
    assert.equal(run.stdout,row.stdout);
    assert.equal(run.stderr.replaceAll(cwd,"<project>"),row.stderr);
    if(row.coverage) coverage(cwd,env.NODE_V8_COVERAGE);
}

export async function targets(api, corpus, output) {
    let accepted=0, refused=0, executions=0;
    for(const name of readdirSync(corpus).sort()) {
        const input=join(corpus,name);
        if (!existsSync(join(input,"case.json"))) continue;
        const row=JSON.parse(readFileSync(join(input,"case.json"),"utf8"));
        const result=check(api,application(input,row));
        const summary=observe(api,result);
        const target=summary.kind==="Accepted" ? emit(api,result,row) : null;
        if (target?.error) summary.target=target.error;
        writeFileSync(join(output,"targets.jsonl"),JSON.stringify([name,summary])+"\n",{flag:"a"});
        if (!row.accepted) {
            refused++;
            assert.ok(!target?.output,name);
            const code=summary.target?.code ?? summary.issue ?? summary.issues?.[0]?.code;
            assert.ok(code && row.diagnostic.includes(code),name+" "+JSON.stringify(summary));
            continue;
        }
        assert.ok(target?.output,name+" "+JSON.stringify(summary));
        accepted++;
        const cwd=join(output,name);
        mkdirSync(cwd);
        for (const file of readdirSync(input,{withFileTypes:true})) {
            if (file.isFile() && /\.(?:mjs|node)$/.test(file.name)) copyFileSync(join(input,file.name),join(cwd,file.name));
        }
        const out=join(cwd,"out");
        await publish(out,target.output,row.worker,target.bindingSite);
        const expected=join(input,"out");
        assert.deepEqual(readdirSync(out).sort(),readdirSync(expected).sort());
        for (const file of readdirSync(out)) {
            assert.ok(readFileSync(join(out,file)).equals(readFileSync(join(expected,file))),name+"/"+file);
        }
        if (!existsSync(join(input,"runs.jsonl"))) continue;
        for (const line of readFileSync(join(input,"runs.jsonl"),"utf8").trimEnd().split("\n")) {
            execute(cwd,JSON.parse(line),executions++);
        }
    }
    console.log("Target outcomes",JSON.stringify({accepted,refused,executions}));
    assert.ok(accepted>0 && refused>0 && executions>0);
}
