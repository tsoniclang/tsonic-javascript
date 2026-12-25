import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { emit } from "./support/adapter.mjs";

const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const { compiler } = await import(new URL("current.mjs", cases));
const { numberBounds } = await import(new URL("generated/number-bounds.mjs", cases));
const engine = compiler(api, emit);

test("operations and bodies with numeric bounds agree with the types written out", async context => {
    const sample = { every: Number(process.env.EVERY ?? 9), from: Number(process.env.FROM ?? 0), count: Number(process.env.COUNT ?? 60) };
    context.diagnostic(JSON.stringify(await numberBounds(engine, sample)));
});
