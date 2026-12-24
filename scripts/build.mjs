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
        const api = await import(pathToFileURL(join(directory, "index.js")));
        await patternReader(api, directory, await portable());
        // The output contains the frontend, whose repository has its own notice.
        await copyFile(new URL("../spec/LICENSE.md", import.meta.resolve("@tsonic/host/build")), join(directory, "LICENSE-tsonic.md"));
        await firstCommand(api, join(directory, "command"), resolve("dist/command"));
    },
});
