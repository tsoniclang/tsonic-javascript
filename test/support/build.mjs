import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { compile } from "@tsonic/host/build";

const temp = resolve(".temp");
await mkdir(temp, {recursive:true});
const root = await mkdtemp(join(temp,"reader-"));
const directory = join(root,"compiler");
const path = "observations.ts";
await compile(directory, root, {
    instance: "test/javascript",
    bridges: [path],
    async extend(add) { add(path,await readFile(new URL(path,import.meta.url))); }
});
await writeFile(join(temp,"reader.json"),JSON.stringify(directory));
