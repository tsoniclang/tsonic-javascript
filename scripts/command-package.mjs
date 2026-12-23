// Writes the command `tsonic-js` as one package that the command can build: the frontend, the command and this backend.
// Usage: node scripts/command-package.mjs INPUT COMMAND OUTPUT. INPUT is the exported frontend, COMMAND the folder of the command.
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { targetSources } from "./target-sources.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const slashed = path => path.split(sep).join("/");

export async function commandPackage(input, folder, output) {
    const spec = JSON.parse(await readFile(join(input, "project.json"), "utf8")), sources = join(output, "src");
    const write = async (path, content) => {
        await mkdir(dirname(join(output, path)), { recursive: true });
        await writeFile(join(output, path), content, { flag: "wx" });
    };
    // The names `@command/run` and `@base/id` as paths from the file at `path`.
    const source = (path, bytes) => write("src/" + path, bytes.toString().replace(/ from "@([a-z0-9/-]+)";$/gm, (whole, name) => {
        if (name.startsWith("tsonic/")) return whole;
        const target = posix.relative(posix.dirname(path), name.startsWith("command/") ? name : "frontend/" + name);
        return ` from "${target.startsWith(".") ? target : "./" + target}";`;
    }));
    // The functions without a body are in the file `native` of this repository.
    const declared = async (path, rules, native) => {
        const names = [...new Set(Object.keys(rules).map(name => name.split(".")[0]))];
        const file = join(sources, path.replace(/ts$/, "mjs"));
        await write("src/" + path.replace(/ts$/, "rules.json"), JSON.stringify(rules, null, 4) + "\n");
        if (names.length > 0) await write(relative(output, file), `export { ${names.join(", ")} } from "${slashed(relative(dirname(file), native))}";\n`);
    };
    const platform = join(root, "dist/compiler/platform.mjs"), writes = [];
    for (const path of spec.sources) writes.push(source("frontend/" + path, await readFile(join(input, "src", path))));
    for (const { source: path, rules } of spec.modules) writes.push(declared("frontend/" + path, rules, platform));
    await targetSources((path, bytes, named) => {
        writes.push(source("backend/" + path, bytes));
        if (named !== null) writes.push(declared("backend/" + path, named.rules, platform));
    }, () => {});
    for (const path of (await readdir(folder, { recursive: true })).map(slashed)) {
        if (path.endsWith(".ts") && !path.startsWith("contract/")) writes.push(source("command/" + path, await readFile(join(folder, path))));
    }
    for (const name of (await readdir(join(root, "command"))).filter(name => name.endsWith(".ts"))) {
        const path = join(root, "command", name), rules = path.replace(/ts$/, "rules.json");
        writes.push(source("backend/command/" + name, await readFile(path)));
        if (existsSync(rules)) writes.push(declared("backend/command/" + name, JSON.parse(await readFile(rules, "utf8")), path.replace(/ts$/, "mjs")));
    }
    const { version, dependencies } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    writes.push(write("package.json", JSON.stringify({ name: "tsonic-js", version, private: true, type: "module", dependencies }, null, 4) + "\n"));
    writes.push(write("tsonic.json", '{ "main": "src/backend/command/main.ts", "targets": ["js"] }\n'));
    await Promise.all(writes);
    await symlink(join(root, "node_modules"), join(output, "node_modules"));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.argv.length !== 5) throw new Error("Usage: node scripts/command-package.mjs INPUT COMMAND OUTPUT");
    await commandPackage(...process.argv.slice(2).map(path => resolve(path)));
}
