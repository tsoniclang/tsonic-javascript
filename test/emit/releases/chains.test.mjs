import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { emit } from "../../support/adapter.mjs";

const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const { compiler } = await import(new URL("current.mjs", cases));
const { chains, compareChains, compareTrees } = await import(new URL("generated/chains.mjs", cases));
const engine = compiler(api, emit);

for (const chain of chains) test(chain.title, async context => {
    context.diagnostic(JSON.stringify(await compareChains(engine, [chain])));
});

test("random values whose types can own each other are released as the plan says", async context => {
    context.diagnostic(JSON.stringify(await compareTrees(engine, 24)));
});
