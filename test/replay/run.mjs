import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadCompiler } from "../../scripts/load-compiler.mjs";
import { sources } from "./source.mjs";
import { targets } from "./targets.mjs";

const [compiler,group,input,output]=process.argv.slice(2);
if (!output || !["source","target"].includes(group)) throw Error("Expected COMPILER source|target INPUT NEW_DIRECTORY");
const api=compiler==="--seed" ? await (await import("./seed.mjs")).loadSeed() : await loadCompiler(resolve(compiler));
mkdirSync(output);
if (group==="source") sources(api,resolve(input),resolve(output));
else await targets(api,resolve(input),resolve(output));
