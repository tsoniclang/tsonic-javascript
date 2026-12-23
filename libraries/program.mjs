import { join } from "node:path";
import ts from "typescript";
import { settings } from "./find.mjs";

const S = ts.SymbolFlags;
// Types that the reader compares with.
const probes = { bytes: "Uint8Array<ArrayBuffer>", anyBytes: "Uint8Array", promise: "Promise<void>", thenable: "PromiseLike<void>", error: "Error",
    callable: "Function", text: "string", number: "number", truth: "boolean", list: "string[]", function: "() => void" };

// One TypeScript program for all libraries, with one source for each folder that asks.
export function open(libraries) {
    const folders = Map.groupBy(libraries, row => row.from), sources = new Map(), node = libraries.find(row => row.native.startsWith("node:"));
    for (const [folder, rows] of folders) {
        sources.set(join(folder, "tsonic.mts"), rows.map(row => `import ${JSON.stringify(row.native)};\n`).join("")
            + Object.entries(probes).map(([name, type]) => `declare const probe_${name}: ${type};\n`).join(""));
    }
    const options = node === undefined ? settings : { ...settings, types: [node.types] };
    const host = ts.createCompilerHost(options), read = host.getSourceFile, exists = host.fileExists, text = host.readFile;
    host.getSourceFile = (path, ...rest) => sources.has(path) ? ts.createSourceFile(path, sources.get(path), options.target, true) : read(path, ...rest);
    host.fileExists = path => sources.has(path) || exists(path);
    host.readFile = path => sources.get(path) ?? text(path);
    // TypeScript would take two copies of the same version for one. They are two libraries.
    host.resolveModuleNameLiterals = (names, from, redirected, all, file) => names.map(name => {
        const found = ts.resolveModuleName(name.text, from, all, host, undefined, redirected, ts.getModeForUsageLocation(file, name, all));
        return found.resolvedModule === undefined ? found : { ...found, resolvedModule: { ...found.resolvedModule, packageId: undefined } };
    });
    const program = ts.createProgram([...sources.keys()], options, host), checker = program.getTypeChecker(), modules = new Map();
    for (const [folder, rows] of folders) {
        const { statements } = program.getSourceFile(join(folder, "tsonic.mts"));
        for (const [index, row] of rows.entries()) modules.set(row, checker.getSymbolAtLocation(statements[index].moduleSpecifier));
    }
    const first = program.getSourceFile(sources.keys().next().value).statements.filter(ts.isVariableStatement);
    const types = Object.fromEntries(first.map(row => row.declarationList.declarations[0]).map(row => [row.name.text.slice(6), checker.getTypeAtLocation(row)]));
    return { program, checker, probes: types, exportsOf: row => exportsOf(checker, row, modules.get(row)) };
}

export const plainSymbol = (checker, symbol) => symbol.flags & S.Alias ? checker.getAliasedSymbol(symbol) : symbol;

// The exports of a library: for each name its symbol and how the output reaches it. Null if the types do not describe the
// module: `@types/node` has no module `node:sys`, and a file of a package can be no module.
function exportsOf(checker, row, symbol) {
    if (symbol === undefined) return null;
    const builtin = row.native.startsWith("node:"), found = new Map(), unnamed = [];
    const common = !builtin && symbol.declarations.some(item => ts.isSourceFile(item) && item.impliedNodeFormat === ts.ModuleKind.CommonJS);
    for (const item of checker.getExportsOfModule(symbol)) {
        const target = plainSymbol(checker, item), value = (target.flags & S.Variable) !== 0;
        const how = common || (builtin && value) ? "member" : "named";
        if (item.name === "default") unnamed.push([target, common ? { how, name: "default" } : { how: "default", name: null }]);
        else if (item.name !== "export=") found.set(item.name, { symbol: target, access: { how, name: item.name } });
    }
    // `export = value`: the module is one object, and its members are the exports.
    const whole = symbol.exports?.get("export=");
    if (whole !== undefined) {
        const target = plainSymbol(checker, whole);
        if (target.flags & S.Variable) {
            for (const item of checker.getPropertiesOfType(checker.getTypeOfSymbol(target))) {
                if (!found.has(item.name)) found.set(item.name, { symbol: item, access: { how: "member", name: item.name } });
            }
        }
        if (!builtin) unnamed.push([target, { how: "whole", name: null }]);
    }
    for (const [target, access] of unnamed) {
        if (/^[A-Za-z_$][\w$]*$/.test(target.name) && target.name !== "default" && !target.name.startsWith("__") && !found.has(target.name)) {
            found.set(target.name, { symbol: target, access });
        }
    }
    return found;
}
