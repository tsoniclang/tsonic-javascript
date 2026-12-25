import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { emit } from "./support/adapter.mjs";

const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const { compiler } = await import(new URL("current.mjs", cases));
const { groups, runPairs } = await import(new URL("generated/pairs.mjs", cases));
const engine = compiler(api, emit);

const every = process.env.EVERY === undefined ? undefined : Number(process.env.EVERY), from = Number(process.env.FROM ?? 0);
for (const group of groups({ every, from })) test(group[0] + " agrees with the model on each path", async context => {
    context.diagnostic(JSON.stringify(await runPairs(engine, group, every === undefined)));
});
