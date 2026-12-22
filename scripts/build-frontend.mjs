import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { checkSource } from "@tsonic/host";
import { emitJavaScript } from "@tsonic/javascript";
import * as input from "../dist/compiler/input.js";
import * as output from "../dist/compiler.js";
import { compile } from "./compiler-project.mjs";

const combined = process.argv[5] === "--target";
if (process.argv.length !== (combined ? 6 : 5)) {
    throw new Error("Usage: node scripts/build-frontend.mjs INPUT RUNTIME NEW_OUTPUT [--target]");
}
const directory = resolve(process.argv[3]);
const evidence = JSON.parse(await readFile(resolve(directory, "evidence.json"), "utf8"));
await compile({ ...input, ...output, checkSource, emitJavaScript }, resolve(process.argv[2]), combined,
    { directory, evidence }, resolve(process.argv[4]));
