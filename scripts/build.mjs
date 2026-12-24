import { copyFile, cp, mkdir, readdir, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build, portable } from "@tsonic/host/build";
import { firstCommand, startText } from "./first-command.mjs";
import { patternReader } from "./pattern-reader.mjs";
import { target } from "./target.mjs";

async function copy(folder, extension, destination) {
    const source = new URL(folder, import.meta.url);
    await mkdir(destination, { recursive: true });
    for (const name of (await readdir(source)).filter(name => name.endsWith(extension)).sort()) {
        await copyFile(new URL(name, source), join(destination, name));
    }
}

// The released compiler has written `compiler`. That one writes the command and the interface as one program in its place, and
// nothing else of it stays.
async function compiled(api, directory) {
    const first = join(directory, "../first"), whole = join(directory, "compiler");
    await rename(whole, first);
    const entries = await firstCommand(api, whole, resolve("dist/compiler"));
    for (const name of ["platform.mjs", "platform"]) await cp(join(first, name), join(whole, name), { recursive: true });
    const lines = entries.filter(({ name }) => name !== "main").map(({ module, name }) => `export { ${name} } from "./compiler/${module}";\n`);
    await writeFile(join(directory, "index.js"), lines.join(""));
    await writeFile(join(directory, "start.mjs"), startText(entries, "./compiler"));
}

await build({
    ...target,
    types: new URL("../compiler/target.d.ts", import.meta.url),
    async assemble(directory) {
        await copy("../src/runtime/", ".mjs", join(directory, "runtime"));
        const api = await import(pathToFileURL(join(directory, "index.js")));
        await patternReader(api, directory, await portable());
        // The output contains the frontend, whose repository has its own notice.
        await copyFile(new URL("../spec/LICENSE.md", import.meta.resolve("@tsonic/host/build")), join(directory, "LICENSE-tsonic.md"));
        await compiled(api, directory);
    },
});
