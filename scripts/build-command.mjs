// Builds the command `tsonic-js` with a compiler: the frontend, this backend and the command as one program.
// Usage: node scripts/build-command.mjs INPUT COMMAND OUTPUT [MAIN]. INPUT is the exported frontend, COMMAND the folder of the command,
// and MAIN another file with `main`.
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as api from "../dist/index.js";
import { linkLibraries } from "../cli/links.js";
import { linkNative, realFolder } from "../cli/native.js";
import { loader } from "../cli/npm.js";
import { publish } from "../cli/publish.js";
import { checkReport, emissionReport } from "../cli/report.js";
import { contentOf } from "../libraries/homes.mjs";
import { backend, commandProject } from "./command-project.mjs";
import { platformFiles } from "./platform-files.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const [input, folder, output] = process.argv.slice(2, 5).map(path => resolve(path));

function fail(lines) {
    for (const line of lines) console.error(line);
    process.exit(1);
}

const { project, described, sources, declarations } = await commandProject(api, input, folder, process.argv[5]);
const check = api.checkSource(project);
if (check.program === null) fail(checkReport(check));
const options = api.createOptions(false), place = realFolder(output);
const platform = new Set([...declarations.map(row => row.source), "src/platform/format.ts"]);
const sites = api.externals(check.program), others = [];
for (const site of sites) {
    if (!platform.has(site.source)) others.push(site);
    else api.linkFunction(options, site.id, "native", "./platform.mjs", "named", site.name);
}
const native = site => site.instance === backend ? join(root, site.source.replace(/\.ts$/, ".mjs")) : sources.native(site.instance, site.source);
const findings = [...await linkNative(api, options, others, native, place),
    ...linkLibraries(api, options, others, described, { loads: await loader(place), contentOf })];
if (findings.length > 0) fail(findings);
const { project: files, diagnostic } = api.emitJavaScript(check.program, options);
if (diagnostic !== null) fail([emissionReport(diagnostic)]);
await publish(output, files, { source: join(root, "dist/runtime"), extra: await platformFiles(join(root, "dist/compiler")), replace: true });
console.log("Emitted", files.files.length, "modules", files.bindings.length, "required bindings");
