import assert from "node:assert/strict";
import { workerData, parentPort } from "node:worker_threads";
import { getHeapStatistics } from "node:v8";
import { performance } from "node:perf_hooks";

async function load(label, path, bytes) {
    const start = performance.now();
    const api = await import(path);
    parentPort.postMessage({load:label, loadMs:performance.now()-start, bytes});
    return api;
}

const row = [1,2,3,4,5,6,7,8];
const allocated = () => getHeapStatistics().total_allocated_bytes;
function sample(fn, n, calls, delta) {
    const before = allocated();
    const start = performance.now();
    let value = 0;
    for (let i=0; i<calls; i++) value += fn(n, delta === false ? i%2 === 0 : delta);
    const ms = performance.now()-start;
    return {value, ms, bytes:allocated()-before};
}
function summary(rows, key) {
    const values = rows.map(r => r[key]).sort((a,b) => a-b);
    return [values[0],values[values.length>>1],values.at(-1)];
}
function measure(name, generated, control) {
    const shared = /retain|upgrade|atomic|locked/i.test(name);
    const n = shared ? 32768 : 262144;
    const argument = name==="indexed" ? row : name==="dispatch" ? false : 2;
    for (const size of [0, 1, 9, 111, n]) {
        for (const arg of name==="dispatch" ? [true,false] : [argument]) {
            assert.equal(generated(size, arg), control(size, arg), name);
        }
    }
    const warmup = 12;
    for (let i=0; i<warmup; i++) {
        const arg = name==="dispatch" ? i%2===0 : argument;
        assert.equal(generated(n,arg),control(n,arg));
    }
    // Use exactly the same number of calls even if one side is slower.
    const calls = shared ? 6 : 32;
    const a = [], b = [];
    for (let i=0; i<11; i++) {
        const one = () => a.push(sample(generated,n,calls,argument));
        const two = () => b.push(sample(control,n,calls,argument));
        if (i%2===0) { one(); two(); } else { two(); one(); }
        assert.equal(a[i].value, b[i].value, name);
    }
    const emitted = summary(a,"ms"), manual = summary(b,"ms");
    parentPort.postMessage({name,n,calls,warmup,samples:a.length,emitted,manual,
        ratio:emitted[1]/manual[1],emittedBytes:summary(a,"bytes"),manualBytes:summary(b,"bytes")});
}

const manual = await load("control", new URL("./control.mjs",import.meta.url));
for (const group of workerData) {
    const library = await load(group.label, group.url, group.bytes);
    for (const name of group.names) {
        const key = group.label==="shared.ts/worker" ? "worker"+name[0].toUpperCase()+name.slice(1) : name;
        measure(key, library[name], manual[key]);
    }
}
