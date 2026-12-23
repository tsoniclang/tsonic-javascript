import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const library = fileURLToPath(new URL("runtime/", import.meta.url));

function checked(names, form) {
    const seen = new Set();
    for (const name of names) {
        if (!form.test(name) || seen.has(name)) throw new Error("Invalid or duplicate output path: " + name);
        seen.add(name);
    }
    return names;
}

// Whether a folder has the manifest of an output.
async function written(directory) {
    try {
        const value = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
        return ["profile", "launcher", "entries", "bindings"].every(field => Object.hasOwn(value, field));
    } catch {
        return false;
    }
}

// Puts the new folder in the place of the old one. If that fails, the old one is back.
async function exchange(directory, staging) {
    const old = staging + ".old";
    await rename(directory, old);
    try {
        await rename(staging, directory);
    } catch (error) {
        await rename(old, directory);
        throw error;
    }
    await rm(old, { recursive: true });
}

// Writes a project into a new folder and returns the paths of its files. The folder appears complete or not at all.
// `source` is the folder with the runtime files, and `extra` has further files by their path. `replace` allows the folder
// of an earlier output.
export async function publish(destination, project, { source = library, extra = new Map(), replace = false } = {}) {
    checked(project.files.map(file => file.path), /^(?:module[0-9]+|start|worker)\.mjs$/);
    checked(project.runtime, /^[a-z-]+\.mjs$/);
    checked([...extra.keys()], /^(?:platform\.mjs|platform\/(?:[a-z]+\.js|package\.json))$/);
    const directory = resolve(destination);
    const exists = existsSync(directory);
    if (exists && !replace) throw new Error("Output path already exists: " + directory);
    if (exists && !await written(directory)) throw new Error("This folder is not the output of a build: " + directory);
    await mkdir(dirname(directory), { recursive: true });
    const staging = await mkdtemp(directory + ".tmp-");
    const write = async (path, contents) => {
        await mkdir(dirname(join(staging, path)), { recursive: true });
        await writeFile(join(staging, path), contents, { flag: "wx" });
    };
    try {
        for (const { path, text } of project.files) await write(path, text);
        for (const [path, contents] of extra) await write(path, contents);
        if (project.runtime.length !== 0) await mkdir(join(staging, "runtime"));
        for (const name of project.runtime) await copyFile(join(source, name), join(staging, "runtime", name));
        const { profile, launcher, exports: entries, bindings } = project;
        await write("manifest.json", JSON.stringify({ profile, launcher, entries, bindings }, null, 2) + "\n");
        if (exists) await exchange(directory, staging);
        else await rename(staging, directory);
    } catch (error) {
        await rm(staging, { recursive: true, force: true });
        throw error;
    }
    return project.files.map(file => join(directory, file.path));
}
