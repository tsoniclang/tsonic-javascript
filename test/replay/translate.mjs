// A case of 0.2.0 as the command takes it now. The files of the cases stay as they were recorded.
import { respelled, respelledScript } from "./spelling.mjs";

const { namesOf } = await import(new URL("statements.mjs", import.meta.resolve("@tsonic/host/build")));

// The arguments without the sources after the root and its exports, and without the files of external functions.
function wordsOf(words) {
    const kept = [];
    for (let at = 0; at < words.length; at += 1) {
        if (words[at] === "--contracts" || words[at] === "--providers") at += 1;
        else kept.push(words[at]);
    }
    let end = kept.findIndex(word => word === "--app" || word === "--library") + 2;
    if (end === 1) return kept;
    while (kept[end] === "--export") end += 2;
    return kept.slice(0, end);
}

const rowsOf = (files, name, field) => files[name] === undefined ? [] : JSON.parse(files[name])[field];
const stem = source => source.replace(/\.ts$/, "");

// The functions of a module without a body: their rules, and a native file that has them from the file of the providers.
function named(module, bindings) {
    const rows = bindings.filter(row => row.source === module.source), name = stem(module.source), added = {};
    added[name + ".rules.json"] = JSON.stringify(Object.fromEntries(namesOf(module).named.map(({ name, facts }) => [name, facts])));
    const file = rows[0]?.specifier.replace(/^\.\.\//, "./");
    if (rows.length > 0 && file !== "./" + name + ".mjs") added[name + ".mjs"] = "export { " + rows.map(row => row.symbol).join(", ") + ' } from "' + file + '";\n';
    return added;
}

function bindingOf({ source, symbol }) {
    return { id: "project/" + source + "#" + symbol, name: symbol, specifier: "../" + stem(source) + ".mjs" };
}

const spelled = ([name, text]) => [name, typeof text !== "string" ? text : name.endsWith(".ts") ? respelled(text) : name.endsWith(".mjs") ? respelledScript(text) : text];

export function translated({ arguments: words, files, runs, recorded }) {
    const modules = rowsOf(files, "contracts.json", "modules"), bindings = rowsOf(files, "providers.json", "bindings");
    const { "contracts.json": _, "providers.json": __, ...others } = files;
    const result = recorded?.manifest === undefined ? recorded : { ...recorded, manifest: { ...recorded.manifest, bindings: recorded.manifest.bindings.map(bindingOf) } };
    // Without providers a module has no native file, also if the case has a file with that name.
    for (const { source } of modules) if (!bindings.some(row => row.source === source)) delete others[stem(source) + ".mjs"];
    const all = Object.assign(others, ...modules.map(module => named(module, bindings)));
    return { arguments: wordsOf(words), files: Object.fromEntries(Object.entries(all).map(spelled)), runs, recorded: result };
}
