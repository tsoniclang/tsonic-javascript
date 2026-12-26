import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { compile } from "../support/project.mjs";

const warmups = 8, rounds = 7;
const text = "a name of some length", longText = "abc{xyz}xy".repeat(100_000);
export const groups = {
    basics: {
        chains: [300_000], calls: [34], divisions: [30_000_000, 3], series: [30_000_000], texts: [300_000, text],
    },
    lists: {
        sieve: [3_000_000], matrix: [160], sorted: [300_000], points: [2_000_000], words: [200_000, text], counted: [1_000_000],
    },
    growth: {
        localText: [10_000_000, "0123456789"], fieldText: [10_000_000, "0123456789"],
    },
    operations: {
        methods: [10_000_000, 37], captures: [10_000_000, 37], joined: [100_000, text],
        cuts: [500_000, text], largeCut: [250_000, longText], compared: [3_000_000, text], spelling: [1_000_000],
        records: [2_000_000], countedWords: [300_000, text], removals: [200_000], choices: [50_000_000],
        optional: [50_000_000], caught: [2_000_000], owners: [2_000_000, 37],
    },
    waits: { items: [10_000_000], nested: [1_000_000] },
};

export async function prepare(group) {
    const root = import.meta.resolve("@tsonic/host/build");
    const source = readFileSync(new URL("../test/cost/" + group + ".ts", root), "utf8");
    const names = Object.keys(groups[group]);
    const { cwd, manifest } = compile({ "main.ts": source }, { names });
    const { raw = {}, ...hand } = await import("./" + group + "/hand.js");
    const built = {};
    for (const { name, module } of manifest.exports) {
        const file = pathToFileURL(join(cwd, "out", module));
        built[name] = (await import(file.href))[name];
    }
    assert.deepEqual(Object.keys(hand).sort(), names.toSorted());
    assert.deepEqual(Object.keys(built).sort(), names.toSorted());
    for (const key of Object.keys(raw)) assert.ok(Object.hasOwn(hand, key), key);
    return { built, hand, raw };
}

async function sample(fn, args) {
    globalThis.gc?.();
    const start = performance.now();
    const value = await fn(...args);
    return { value, ms: performance.now() - start };
}

function median(times) {
    return times.slice(warmups).sort((a, b) => a - b)[rounds >> 1];
}

async function measure(pair, name, args) {
    const functions = [pair.built[name], pair.hand[name]];
    if (pair.raw[name]) functions.push(pair.raw[name]);
    const times = functions.map(() => []);
    for (let round = 0; round < warmups + rounds; round++) {
        let answer;
        for (let step = 0; step < functions.length; step++) {
            const i = (step + round) % functions.length;
            const { value, ms } = await sample(functions[i], args);
            if (step === 0) answer = value;
            else assert.equal(value, answer, name);
            times[i].push(ms);
        }
    }
    const [tsonic, checked, raw = checked] = times.map(median);
    const samples = { tsonic: times[0], checked: times[1], raw: times[2] ?? times[1] };
    return { name, tsonic, checked, raw, ratio: tsonic / checked, rawRatio: tsonic / raw, limit: 1.1, samples };
}

async function run(selection) {
    const failures = [];
    console.log(JSON.stringify({ node: process.version, cpu: cpus()[0].model, warmups, rounds }));
    for (const group of selection) {
        assert.ok(Object.hasOwn(groups, group), "Unknown group " + group);
        const pair = await prepare(group);
        for (const [name, args] of Object.entries(groups[group])) {
            const row = await measure(pair, name, args);
            console.log(JSON.stringify({ group, ...row }));
            if (row.ratio > row.limit) failures.push(name);
        }
    }
    assert.deepEqual(failures, [], "Over the time limit: " + failures.join(", "));
}

if (import.meta.main) await run(process.argv.length > 2 ? process.argv.slice(2) : Object.keys(groups));
