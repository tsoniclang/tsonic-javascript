import { test } from "node:test";
import * as api from "@tsonic/javascript";
import { emit } from "./support/adapter.mjs";

const cases = new URL("../test/cases/", import.meta.resolve("@tsonic/host/build"));
const { compiler } = await import(new URL("current.mjs", cases));
const { knownArms } = await import(new URL("generated/known-arms.mjs", cases));
const engine = compiler(api, emit);

test("each owner in a union with an arm that needs a finish ends once", async context => {
    context.diagnostic(JSON.stringify(await knownArms(engine, 4000)));
});
