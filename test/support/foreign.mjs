import { compile, sandbox, write } from "./project.mjs";

// The rules of a function that fails in no way and needs nothing. A test changes what it is about.
export const quiet = { fails: false, reenters: false, thread: "any", requires: "nothing" };
export const lent = { escapes: "no" };

// The files for a module of functions without a body. Each one is { declaration, rules }.
export function moduleOf(name, functions, header = "") {
    const text = header + functions.map(row => "export declare function " + row.declaration + ";\n").join("");
    const rules = Object.fromEntries(functions.map(({ declaration, rules }) => [/^\w+/.exec(declaration)[0], { ...quiet, ...rules }]));
    return { [name + ".ts"]: text, [name + ".rules.json"]: JSON.stringify(rules) };
}

// Compiles a library that uses the functions of `foreign.ts`. `native` is the text of its native file. `prepare` adds what
// that file needs.
export function foreign(program, names, functions, { native = null, header, prepare, reject } = {}) {
    const files = { ...moduleOf("foreign", functions, header), "main.ts": program }, cwd = sandbox(files);
    prepare?.(cwd);
    if (native !== null) write(cwd, "foreign.mjs", native);
    return compile(files, { cwd, names, reject });
}
