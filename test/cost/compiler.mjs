import assert from "node:assert/strict";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";
import { loadCompiler } from "../../scripts/load-compiler.mjs";
import { compile } from "../../scripts/compiler-project.mjs";
import { check, limits, observe } from "../replay/projects.mjs";

const [compiler, input] = process.argv.slice(2);
if (!input) throw Error("Usage: node test/cost/compiler.mjs COMPILER INPUT");
const start = performance.now();
const api = compiler === "--seed" ? (await import("../replay/seed.mjs")).loadSeed() : await loadCompiler(resolve(compiler));
const loaded = performance.now();
const allocated = () => getHeapStatistics().total_allocated_bytes;
const before = allocated();
await compile(api, resolve(input), true);
assert.ok(!process.exitCode, "The compiler project must pass before timing conversions");
console.log(JSON.stringify({compiler, loadMs:loaded-start, checkMs:performance.now()-loaded, bytes:allocated()-before}));

function fixture(count) {
    const root = ["cost", "convert.ts"];
    const source = `
        class View implements Copyable {
            value: borrow<int8, x>;
            constructor(x: int8) { this.value = x; }
        }
        type Forward = (v: owned<View>) => View;
        function pass(v: owned<View>): View { return move(v); }
        ${Array.from({length:count}, (_,i) => "function f"+i+"():void { const forward:Forward = pass; }").join("\n")}
        export function main(): void {}
    `;
    const bytes = Buffer.from(source).toString("base64");
    return {roots:[root], application:true, prelude:true, limits, mappings:[],
        inputs:[{key:root, logical:root[1], path:root[1], bytes}]};
}

for (const conversions of [256, 2048]) {
    const project = fixture(conversions);
    const samples = [];
    for (let i=0; i<8; i++) {
        const bytes = allocated();
        const t = performance.now();
        const result = check(api, project);
        const elapsed = performance.now()-t;
        const used = allocated()-bytes;
        if (api.outcomeKind(result)!=="Accepted") throw Error(JSON.stringify(observe(api, result)));
        assert.ok(api.entryCount(result) >= conversions);
        if (i>=3) samples.push({ms:elapsed, bytes:used});
    }
    console.log(JSON.stringify({conversions,warmup:3,samples}));
}
