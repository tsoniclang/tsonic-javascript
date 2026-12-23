import { join } from "node:path";
import ts from "typescript";
import { settings } from "./find.mjs";

// One TypeScript program for all libraries of one folder. `exportsOf` gives the exported names of a library.
export function open(folder, libraries) {
    const entry = join(folder, "tsonic.mts"), node = libraries.find(row => row.native.startsWith("node:"));
    const source = libraries.map(row => `import ${JSON.stringify(row.native)};\n`).join("");
    const options = node === undefined ? settings : { ...settings, types: [node.types] };
    const host = ts.createCompilerHost(options), read = host.getSourceFile, exists = host.fileExists, text = host.readFile;
    host.getSourceFile = (path, ...rest) => path === entry ? ts.createSourceFile(path, source, options.target, true) : read(path, ...rest);
    host.fileExists = path => path === entry || exists(path);
    host.readFile = path => path === entry ? source : text(path);
    const program = ts.createProgram([entry], options, host), checker = program.getTypeChecker();
    const imports = program.getSourceFile(entry).statements;
    const modules = new Map(libraries.map((row, index) => [row, checker.getSymbolAtLocation(imports[index].moduleSpecifier)]));
    return {
        checker,
        exportsOf(row) {
            const symbol = modules.get(row);
            if (symbol === undefined) throw new Error("No types for " + row.native);
            const names = new Map(checker.getExportsOfModule(symbol).map(item => [item.name, item]));
            // `export = value`: the module is one object, and its members are the exports.
            const whole = symbol.exports?.get("export=");
            if (whole !== undefined) {
                const target = whole.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(whole) : whole;
                if (target.flags & ts.SymbolFlags.Variable) {
                    for (const item of checker.getPropertiesOfType(checker.getTypeOfSymbol(target))) {
                        if (!names.has(item.name)) names.set(item.name, item);
                    }
                }
            }
            return names;
        },
    };
}
