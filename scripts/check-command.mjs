// Checks the command with the compiler in `dist`.
import { resolve } from "node:path";
import * as api from "../dist/index.js";
import { checkReport } from "../dist/report.js";
import { commandProject } from "./command-project.mjs";

const [input, folder] = process.argv.slice(2);
const { project } = await commandProject(api, resolve(input), resolve(folder));
const check = api.checkSource(project);
if (check.program === null) {
    for (const line of checkReport(check)) console.error(line);
    process.exitCode = 1;
} else console.log("Accepted", api.programModules(check.program).length, "modules");
