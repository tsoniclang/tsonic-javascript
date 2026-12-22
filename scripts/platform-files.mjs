import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const approved = JSON.parse(await readFile(new URL("../runtime/node.json", import.meta.url), "utf8"));

export function digest(value) {
    return createHash("sha256").update(value).digest("hex");
}

export async function platformFiles(directory, assemble) {
    const files = new Map();
    for (const [name, id] of Object.entries(approved.files)) {
        const path = assemble && name === "platform.mjs" ? new URL("../runtime/platform.mjs", import.meta.url) : join(directory, name);
        const contents = await readFile(path);
        if (digest(contents) !== id) throw new Error("Unreviewed Node runtime file " + name);
        files.set(name, contents);
    }
    return files;
}

export function identity(modules) {
    if (digest(JSON.stringify(modules)) !== approved.contracts) throw new Error("Unreviewed platform contract");
    return {
        artifact: "sha256:" + approved.files["platform.mjs"],
        dependencyClosure: "sha256:" + digest(JSON.stringify(approved))
    };
}
