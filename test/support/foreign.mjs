import { compile, sandbox, write } from "./project.mjs";

// The rules of a function that fails in no way and needs nothing. A test changes what it is about.
export const quiet = { fails: false, reenters: false, thread: "any", requires: "nothing" };
export const lent = { escapes: "no" };

// The files for a module of functions without a body. Each one is { declaration, rules }.
// `header` has other declarations, and `types` their rules.
export function moduleOf(name, functions, header = "", types = {}) {
    const text = header + functions.map(row => "export declare function " + row.declaration + ";\n").join("");
    const rules = Object.fromEntries(functions.map(({ declaration, rules }) => [/^\w+/.exec(declaration)[0], { ...quiet, ...rules }]));
    for (const [key, own] of Object.entries(types)) rules[key] = own.category === undefined ? { ...quiet, ...own } : own;
    return { [name + ".ts"]: text, [name + ".rules.json"]: JSON.stringify(rules) };
}

// Compiles a library that uses the functions of `foreign.ts`. `native` is the text of its native file. `prepare` adds what
// that file needs.
export function foreign(program, names, functions, { native = null, header, types, prepare, reject } = {}) {
    const files = { ...moduleOf("foreign", functions, header, types), "main.ts": program }, cwd = sandbox(files);
    prepare?.(cwd);
    if (native !== null) write(cwd, "foreign.mjs", native);
    return compile(files, { cwd, names, reject });
}
