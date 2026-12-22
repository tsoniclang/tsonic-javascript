import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { execute, exercise, inert, sandbox, write } from "./support/project.mjs";
import { foreign, input, qualify } from "./support/foreign.mjs";

test("signed minimum is guarded before C abs and the acknowledged call has no runtime closure", () => {
    const operations = [{name:"abs",declaration:"abs(x:int32):int32",arity:1,
        parameters:[{...input,condition:"ExcludeSignedMinimum"}]}];
    const program = `
        import { abs } from "./foreign.js";
        export function magnitude(x:int32):int32|null {
            if (x === -2147483648) return null;
            return unsafe(() => abs(x));
        }
    `;
    const prepare = cwd => {
        const headers = join(dirname(process.execPath),"../include/node");
        const file = fileURLToPath(new URL("./support/magnitude.c",import.meta.url));
        execFileSync("cc",["-std=c11","-Wall","-Werror","-fPIC","-shared","-I",headers,file,"-o","magnitude.node"],{cwd});
        return ["magnitude.node"];
    };
    const provider = `
        import { createRequire } from "node:module";
        const native = createRequire(import.meta.url)("./magnitude.node");
        export let calls=0;
        export function abs(x) { calls++; return native.magnitude(x); }
    `;
    const output = foreign(program,["magnitude"],operations,{provider,prepare});
    inert(output);
    const generated = readFileSync(join(output.cwd,"out",output.manifest.entries[0].module),"utf8");
    assert.doesNotMatch(generated,/unsafe|=>|function\s*\(/);
    exercise(output, `
        import { calls } from "./provider.mjs";
        assert.equal(api.magnitude(-2147483648),null);
        assert.equal(calls,0);
        assert.equal(api.magnitude(-42),42);
        assert.equal(calls,1);
        assert.equal(api.magnitude(2147483647),2147483647);
        assert.equal(calls,2);
    `);
});

const address = {...input,normalWrite:"Replace",failureWrite:"Replace"};
const operations = [
    {name:"write", declaration:"write(x:mut<int32>, fail:boolean):void", parameters:[address,input],
        failure:"MayFail", convention:"Locations", arity:3},
    {name:"address", declaration:"address(x:mut<int32>):mut<int32>", parameters:[{...input,normalWrite:"Contents"}],
        convention:"Locations",arity:3},
    {name:"call", declaration:"call(cb:()=>int32):int32", parameters:[{...input,callback:"DuringCall"}],
        reentrant:true, failure:"MayFail", arity:1},
    {name:"register", declaration:"register(cb:owned<()=>int32>):void",
        parameters:[{...input,retained:true,callback:"Retained"}],arity:1},
];
const program = `
    import { write, address, call, register } from "./foreign.js";
    class Pair {
        a:int32; b:int32;
        constructor() { this.a=0; this.b=0; }
    }
    function add(x:mut<int32>):void { x += 1; }
    export function amend(box:mut<Pair>,fail:boolean):void { write(box.a,fail); }
    export function locate(box:mut<Pair>):void { add(address(box.b)); }
    export function now(x:int32):int32 { return call(() => x); }
    export function later(x:owned<int32>):void { register(move(() => x)); }
`;
const names = ["amend","locate","now","later"];
const provider = `
    export const error = new Error("provider failure");
    export let saved;
    export function write(base,key,fail) { base[key] += 1; if(fail) throw error; }
    export function address(base,key,out) { out[0]=key; return base; }
    export function call(cb) { return cb(); }
    export function register(cb) { saved=cb; }
`;
test("a provider receives the actual location, retains an owned snapshot and preserves failure identity", () => {
    const output = foreign(program,names,operations,{provider});
    assert.equal(output.manifest.bindings.length,4);
    assert.deepEqual(output.manifest.bindings.map(b=>b.convention).sort(),["Locations","Locations","Values","Values"]);
    exercise(output, `
        import { saved,error } from "./provider.mjs";
        const pair={a:40,b:4};
        api.amend(pair,false); assert.deepEqual(pair,{a:41,b:4});
        assert.throws(()=>api.amend(pair,true),e=>e===error);
        assert.deepEqual(pair,{a:42,b:4});
        api.locate(pair); assert.deepEqual(pair,{a:42,b:5});
        assert.equal(api.now(7),7);
        assert.equal(saved,undefined);
        api.later(42);
        assert.equal(saved(),42);
        saved.release?.();
    `);
});
for (const [label, options,reject] of [
    ["unavailable", {provider:null},/JS_PROVIDER.*binding/],
    ["revision", {revision:"old"},/JS_PROVIDER.*binding/],
    ["ABI", {convention:"Values"},/JS_PROVIDER.*Locations/],
    ["artifact",{evidence:{artifact:""}},/JS_PROVIDER.*evidence/],
    ["dependency",{evidence:{dependencyClosure:" "}},/JS_PROVIDER.*evidence/],
    ["import",{evidence:{importOnlyRun:""}},/JS_PROVIDER.*evidence/],
    ["inert",{evidence:{inert:false}},/JS_PROVIDER.*evidence/],
    ["profile",{evidence:{profile:"NodeWorker"}},/JS_PROVIDER.*Node/],
]) {
    test("refuse publication for provider " + label,()=>{
        foreign(program,names,operations,{provider,...options,reject});
    });
}

test("conformance detects work on load both directly and in a dependency", () => {
    const code='console.log("side effect");';
    for (const nested of [false,true]) {
        const cwd=sandbox();
        if (nested) write(cwd,"child.mjs",code);
        assert.throws(()=>qualify(cwd,nested?'import "./child.mjs";':code,[],nested?["child.mjs"]:[]),
            /provider import produced output/);
    }
    const cwd=sandbox();
    assert.throws(()=>qualify(cwd,"export function wrong(x){}",[{name:"wrong",arity:2}]),/Expected values/);
});

test("only explicit initialization causes work, including under dynamic loading", () => {
    const definitions=[{name:"init",declaration:"init():void",parameters:[],arity:0}];
    const text=`
        import { init } from "./foreign.js";
        export function run():void { init(); }
        export function plain():int32 { return 42; }
    `;
    const output=foreign(text,["run","plain"],definitions,{
        prepare(cwd) {
            write(cwd,"child.mjs",'export function init() { console.log("ready"); }');
            return ["child.mjs"];
        },provider:'export { init } from "./child.mjs";',
    });
    inert(output);
    const path="./out/"+output.manifest.entries[0].module;
    const call=`const api=await import("${path}"); if(api.plain()!==42) throw Error();`;
    assert.equal(execute(output.cwd,call).stdout,"");
    assert.equal(execute(output.cwd,call+"api.run();").stdout,"ready\n");
});
