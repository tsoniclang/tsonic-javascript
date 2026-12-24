import { chain } from "./out/js/module0.mjs";
import * as native from "./src/index.mjs";
for (const n of process.argv.slice(2).map(Number)) { const before = native.released, t = performance.now(), whole = chain(n); console.log(n, whole ? "released" : "an error was caught", native.released - before, ((performance.now() - t) * 1e6 / n).toFixed(0) + " ns each"); }
