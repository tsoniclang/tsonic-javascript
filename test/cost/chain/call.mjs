// node call.mjs 1000 1000000: how long the release of a chain with so many nodes takes, for each node.
import { readFileSync } from "node:fs";
import * as native from "./src/index.mjs";

const manifest = new URL("./out/js/manifest.json", import.meta.url);
const built = {};
for (const { name, module } of JSON.parse(readFileSync(manifest, "utf8")).exports) {
    built[name] = (await import(new URL(module, manifest)))[name];
}

// The same by hand. `calls` needs a call inside the other for each node, so it ends for a long chain.
function calls(node) {
    native.note(node.file);
    if (node.next !== null) calls(node.next);
}
function loop(node) {
    for (; node !== null; node = node.next) native.note(node.file);
}

const million = 1_000_000;
function measure(name, length, build, close) {
    const rounds = Math.max(1, Math.ceil(million / length)), samples = [];
    let text = "";
    for (let sample = 0; sample < 7; sample += 1) {
        const chains = Array.from({ length: rounds }, () => build(length)), before = native.released, start = performance.now();
        try { for (const chain of chains) close(chain); } catch (error) { text = `, ${native.released - before} released, then ${error.name}`; }
        samples.push((performance.now() - start) * 1e6 / (rounds * length));
    }
    console.log(`${name}, ${length} nodes: ${samples.sort((a, b) => a - b)[3].toFixed(1)} ns for each node${text}`);
}
for (const length of process.argv.slice(2).map(Number)) {
    measure("the output", length, built.build, built.close);
    measure("the output, the file after the rest", length, built.buildLate, built.closeLate);
    measure("a call for each node", length, built.build, calls);
    measure("a loop by hand", length, built.build, loop);
    const before = native.released;
    try { built.closeTasks(length); console.log(`tasks, ${length}: all closed`); }
    catch (error) { console.log(`tasks, ${length}: ${native.released - before} closed, then ${error.name}`); }
}
// The tasks that were not closed would go on forever.
process.exit();
