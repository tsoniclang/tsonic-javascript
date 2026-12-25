import { test } from "node:test";
import { engine, generated } from "../../support/generated.mjs";

const { numberBounds } = await generated("number-bounds");

test("operations and bodies with numeric bounds agree with the types written out", async context => {
    const sample = { every: Number(process.env.EVERY ?? 9), from: Number(process.env.FROM ?? 0), count: Number(process.env.COUNT ?? 60) };
    context.diagnostic(JSON.stringify(await numberBounds(engine, sample)));
});
