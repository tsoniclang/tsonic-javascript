import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { emit } from "./support/adapter.mjs";

const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const { compiler } = await import(new URL("current.mjs", cases));
const { givenAway } = await import(new URL("generated/given-away.mjs", cases));
const engine = compiler(api, emit);

test("an owner given away and its replacement are released once", async context => {
    context.diagnostic(JSON.stringify(await givenAway(engine, Number(process.env.EVERY ?? 8))));
});
