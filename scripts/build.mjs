import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "@tsonic/host/build";
import { target } from "./target.mjs";

await build({
    ...target,
    types: new URL("../compiler/target.d.ts", import.meta.url),
    async assemble(directory) {
        for (const name of ["driver", "messages", "manifests", "publish"]) {
            await copyFile(new URL("../cli/" + name + ".js", import.meta.url), join(directory, name + ".js"));
        }
    }
});
