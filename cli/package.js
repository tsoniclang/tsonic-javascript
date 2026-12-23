import { readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

// The target of this package.
export const target = "js";

const fields = ["name", "main", "targets", "source", "files", "native", "output", "ambient"];
const record = value => typeof value === "object" && value !== null && !Array.isArray(value);
const label = value => typeof value === "string" && value !== "";

export const isFile = path => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

export function readJson(path) {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path)));
    if (!record(value)) throw new Error("Expected an object in " + path);
    return value;
}

// Whether a path stays in the package.
const inner = path => !/^\/|\\|(?:^|\/)\.\.(?:\/|$)/.test(path);
const holds = (folder, path) => !(relative(folder, path) + sep).startsWith(".." + sep);

function targetsOf(value, wrong) {
    const names = record(value) ? Object.keys(value) : value;
    if (!Array.isArray(names) || names.length === 0 || new Set(names).size !== names.length) throw wrong("targets");
    for (const name of names) if (typeof name !== "string" || !/^[a-z][a-z0-9-]*$/.test(name)) throw wrong("targets");
    return names;
}

// A pattern with each of these placeholders once and no other.
function pattern(text, ...names) {
    const found = Array.from(text.matchAll(/\{([^{}]*)\}/g), match => match[1]);
    return inner(text) && found.length === names.length && names.every(name => found.includes(name)) && !/[{}]/.test(text.replace(/\{[^{}]*\}/g, ""));
}

// The places of the ambient modules in the text of the settings.
function placed(names, path) {
    const text = readFileSync(path, "utf8");
    let from = text.indexOf('"ambient"') + '"ambient"'.length;
    return names.map(specifier => {
        const word = JSON.stringify(specifier), at = text.indexOf(word, from), start = Buffer.byteLength(text.slice(0, at));
        if (at < 0) throw new Error("Write the name " + word + " without escapes in " + path);
        from = at + word.length;
        return { specifier, path: relative(process.cwd(), path).replaceAll("\\", "/"), start, end: start + Buffer.byteLength(word) };
    });
}

// The settings in the `tsonic.json` of a folder: { name, main, targets, source, files, native, output, ambient }, or null without
// such a file. `source` and `output` are folders, and `output` is the one for this target.
export function settings(folder) {
    const path = join(folder, "tsonic.json");
    if (!isFile(path)) return null;
    const value = readJson(path), wrong = field => new Error("Wrong field " + field + " in " + path);
    for (const field of Object.keys(value)) if (!fields.includes(field)) throw new Error("Unknown field " + field + " in " + path);
    for (const field of ["name", "main", "source", "files", "native", "output"]) if (value[field] !== undefined && !label(value[field])) throw wrong(field);
    const { name = null, main = null, targets, source = "src", files = "{path}.{target}", native = "{path}", output = "out/{target}", ambient = [] } = value;
    if (name !== null && (/^\.{0,2}(?:\/|$)/.test(name) || /^tsonic(?:[/:]|$)/.test(name))) throw wrong("name");
    if (main !== null && (!inner(main) || !main.endsWith(".ts"))) throw wrong("main");
    if (!inner(source)) throw wrong("source");
    if (!pattern(files, "path", "target")) throw wrong("files");
    if (!Array.isArray(ambient) || !ambient.every(label)) throw wrong("ambient");
    if (!pattern(native, "path") && !pattern(native, "path", "target")) throw wrong("native");
    const row = { name, main, targets: targetsOf(targets, wrong), source: resolve(folder, source), files, native, ambient: placed(ambient, path) };
    const own = record(targets) && Object.hasOwn(targets, target) ? targets[target] : {};
    if (!record(own)) throw wrong("targets." + target);
    for (const field of Object.keys(own)) if (field !== "output") throw new Error("Unknown field targets." + target + "." + field + " in " + path);
    const place = own.output ?? output;
    if (!label(place) || !(pattern(place) || pattern(place, "target"))) throw wrong("output");
    const written = resolve(folder, place.replace("{target}", target));
    if (holds(written, row.source) || holds(written, folder)) throw wrong("output");
    return { ...row, output: written };
}
