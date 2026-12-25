import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { emit } from "./support/adapter.mjs";

const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const { compiler } = await import(new URL("current.mjs", cases));
const { bodies } = await import(new URL("generated/bodies.mjs", cases));
const engine = compiler(api, emit);

test("a body finishes and releases each value once, in the order of the language", async context => {
    const count = Number(process.env.COUNT ?? 1000), seed = Number(process.env.SEED ?? 1);
    context.diagnostic(JSON.stringify(await bodies(engine, { count, seed })));
});
