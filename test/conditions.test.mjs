import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { emit } from "./support/adapter.mjs";

const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const { compiler } = await import(new URL("current.mjs", cases));
const { conditions, checkConditions } = await import(new URL("generated/conditions.mjs", cases));
const engine = compiler(api, emit);

const sample = { step: Number(process.env.STEP ?? 97), count: Number(process.env.COUNT ?? 400), first: Number(process.env.FIRST ?? 0) };
for (const group of conditions(sample)) test(group[0] + " leaves no owner unfinished", async context => {
    context.diagnostic(JSON.stringify(await checkConditions(engine, group)));
});
