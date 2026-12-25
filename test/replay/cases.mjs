import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const corpus = new URL("./corpus/", import.meta.url);
const file = name => new URL(name + ".json", corpus);

// Names relative to the corpus, in the order of the alphabet.
export async function caseNames() {
    return (await readdir(corpus, { recursive: true })).filter(path => path.endsWith(".json"))
        .map(path => path.replaceAll("\\", "/").slice(0, -5)).sort();
}

export async function readCase(name) { return JSON.parse(await readFile(file(name), "utf8")); }

export async function writeCase(name, { arguments: words, files, runs, recorded }) {
    const path = file(name);
    await mkdir(dirname(path.pathname), { recursive: true });
    await writeFile(path, JSON.stringify({ arguments: words, files, runs, recorded }, null, 2) + "\n");
}

// A name selects a case or a whole group.
export function selected(names, choices) {
    if (choices.length === 0) return names;
    for (const choice of choices) {
        if (!names.some(name => name === choice || name.startsWith(choice + "/"))) throw new Error("No such case: " + choice);
    }
    return names.filter(name => choices.some(choice => name === choice || name.startsWith(choice + "/")));
}
