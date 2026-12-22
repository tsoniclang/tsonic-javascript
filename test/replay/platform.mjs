// A separate client of the real portable modules and the verified Node
// provider. No extra test entry points are part of the compiler artifact.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { publish } from "../../dist/publish.js";
import { loadCompiler } from "../../scripts/load-compiler.mjs";
import { platformFiles, identity, verifyImport } from "../../scripts/platform-files.mjs";
import { check, observe, limits } from "./projects.mjs";

const client = `
import { type uint32, move } from "./platform/core.js";
import { SourceText } from "./platform/text.js";
import { SourceCursor } from "./model/source.js";
import { Uint32Vector } from "./platform/uint32-vector.js";
import { chooseLeft, chooseRight, isLeft, leftValue, rightValue, variantLeft, variantRight, onLeft,
    projectLeft, projectRight } from "./platform/choice.js";
import { createList, appendRow, rowAt, rowCount, popRow } from "./platform/list.js";

export function choices():boolean {
    const zero = chooseLeft<uint32,string>(0);
    const error = chooseRight<uint32,string>("missing");
    if (!isLeft(zero) || leftValue(zero) !== 0 || isLeft(error) || rightValue(error) !== "missing") return false;
    const f = variantLeft<boolean,boolean>(false);
    const g = variantRight<boolean,boolean>(false);
    const a = f;
    const b = g;
    const left = projectLeft(a);
    const right = projectRight(b);
    return onLeft(a) && !onLeft(b) && left !== null && !left && projectRight(a) === null
        && right !== null && !right && projectLeft(b) === null;
}

export function positions():boolean {
    let cursor = new SourceCursor(new SourceText("🛰\\r\\nZ",7));
    const zero = cursor.lineAt(0);
    const past = cursor.lineAt(1);
    const ordinal = zero.ordinal();
    const limit = past.scannedLimit();
    if (ordinal === null || ordinal !== 0 || zero.scannedLimit() !== null || past.ordinal() !== null
        || limit === null || limit !== 0) return false;
    cursor.mark();
    const code = cursor.read();
    if (code === null || code !== 128752 || cursor.position() !== 2 || cursor.bytePosition() !== 4) return false;
    cursor.read(); cursor.read();
    const next = cursor.lineAt(4).ordinal();
    if (next === null || next !== 1) return false;
    cursor.settle(false);
    const restored = cursor.lineAt(4).scannedLimit();
    return cursor.position() === 0 && restored !== null && restored === 0;
}

export function growth():boolean {
    let values = new Uint32Vector(4096);
    let rows = createList<uint32>();
    for (let i:uint32=0; i<4096; i+=1) { values.append(i); appendRow(rows,i); }
    if (rowAt(rows,0)!==0 || rowAt(rows,2048)!==2048 || popRow(rows)!==4095) return false;
    if (values.at(0)!==0 || values.at(2048)!==2048 || values.pop()!==4095) return false;
    values.truncate(1); values.append(42);
    const owner = chooseLeft<Uint32Vector,string>(move(values));
    return rowCount(rows)===4095 && leftValue(owner).at(1)===42;
}
`;
const [compiler,input,runtime,output]=process.argv.slice(2);
const api=compiler==="--seed" ? (await import("./seed.mjs")).loadSeed() : await loadCompiler(resolve(compiler));
const spec=JSON.parse(await readFile(join(input,"project.json"),"utf8"));
const sources=["probe.ts","model/range.ts","model/source.ts","platform/text.ts","platform/uint32-vector.ts",
    "platform/core.ts","platform/choice.ts","platform/words.ts","platform/strings.ts","platform/list.ts"];
const key=path=>["portable",path];
const files=await Promise.all(sources.map(async path=>{
    const bytes=path==="probe.ts" ? Buffer.from(client) : await readFile(join(input,"src",path));
    return {key:key(path),path,logical:path,bytes:bytes.toString("base64"),external:spec.modules.find(m=>m.source===path)};
}));
const result=check(api,{application:false,roots:sources.map(key),inputs:files,limits,prelude:false,mappings:[]});
if (api.outcomeKind(result)!=="Accepted") throw Error(JSON.stringify(observe(api,result)));
const program=api.checkedProgram(result);
const fileset=await platformFiles(resolve(runtime),false);
const evidence=await verifyImport(resolve(runtime),identity(spec.modules));
const proof=api.nodeEvidence(evidence.artifact,evidence.dependencyClosure,evidence.importOnlyRun);
const providers=[];
for(let i=0;i<api.declarationCount(result);i++) {
    const link=api.nodeProvider(program,i,proof);
    if (link) {
        assert.equal(evidence.symbols[link.binding.symbol],link.arity);
        providers.push(link.binding);
    }
}
const selections=["growth","positions","choices","fits"].map(name=>api.compilerSelection(program,name==="fits"?1:0,name));
const emitted=api.emitJavaScript(program,api.nodeOptions([],providers,selections));
if (emitted.diagnostic) throw Error(emitted.diagnostic.message);
await publish(output,emitted.project,false,binding=>api.bindingSite(program,binding),fileset);
const controls=await loadCompiler(resolve(output));
const max=4294967295;
const fits=[controls.fits(max,0,max),controls.fits(1,3,4),controls.fits(5,0,4),controls.fits(max-1,4,max)];
assert.deepEqual(fits,[true,true,false,false]);
for(const probe of ["growth","positions","choices"]) assert.equal(controls[probe](),true,probe);
console.log("Portable platform checks",JSON.stringify(fits),"growth positions choices");
