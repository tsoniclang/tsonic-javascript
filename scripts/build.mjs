import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build, portable } from "@tsonic/host/build";
import { firstCommand } from "./first-command.mjs";
import { patternReader } from "./pattern-reader.mjs";
import { target } from "./target.mjs";

async function copy(folder, extension, destination) {
    const source = new URL(folder, import.meta.url);
    await mkdir(destination, { recursive: true });
    for (const name of (await readdir(source)).filter(name => name.endsWith(extension)).sort()) {
        await copyFile(new URL(name, source), join(destination, name));
    }
}

await build({
    ...target,
    types: new URL("../compiler/target.d.ts", import.meta.url),
    async assemble(directory) {
        await copy("../src/runtime/", ".mjs", join(directory, "runtime"));
        await copy("../cli/", ".js", directory);
        await copy("../cli/", ".js", directory);
        const api = await import(pathToFileURL(join(directory, "index.js")));
        await patternReader(api, directory, await portable());
        await firstCommand(api, join(directory, "command"), resolve("dist/command"));
    },
});
