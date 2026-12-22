import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { compile } from "@tsonic/host/build";
import { formats } from "../../scripts/target-sources.mjs";

// Compiles the output tree and its printer with a client that builds trees from Node.
const client = "test/output/client.ts";
const root = new URL("../../", import.meta.url);
const parent = resolve(".temp");
await mkdir(parent, { recursive: true });
const directory = await mkdtemp(join(parent, "output-"));
const entries = await compile(join(directory, "compiler"), directory, {
    instance: "test/output",
    bridges: [client],
    async extend(add, map) {
        for (const name of ["id", "arena", "id-list", "uint32-vector", "text-index"]) map("@base/" + name, "base/" + name + ".ts");
        for (const name of ["strings", "unicode", "list"]) map("@platform/" + name, "platform/" + name + ".ts");
        const format = formats();
        add(format.source, Buffer.from(format.text), format);
        for (const folder of ["src/tree/", "src/printer/", "src/runtime/", "src/project/"]) {
            for (const name of (await readdir(new URL(folder, root))).sort()) if (name.endsWith(".ts")) add(folder + name, await readFile(new URL(folder + name, root)));
        }
        add(client, await readFile(new URL(client, root)));
    }
});
const lines = entries.map(({ name, module }) => 'export { ' + name + ' } from "./compiler/' + module + '";');
await writeFile(join(directory, "index.mjs"), lines.join("\n") + "\n");
await writeFile(join(parent, "output.json"), JSON.stringify(directory));
