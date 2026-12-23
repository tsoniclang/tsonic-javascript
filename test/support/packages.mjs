import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { compile, sandbox } from "./project.mjs";

// A project with the types of Node and with packages: { name: { types, code } }.
export function project(packages = {}) {
    const cwd = sandbox();
    mkdirSync(join(cwd, "node_modules"));
    symlinkSync(resolve("node_modules/@tsonic/host/node_modules/@types"), join(cwd, "node_modules/@types"));
    for (const [name, { types, code }] of Object.entries(packages)) {
        const at = join(cwd, "node_modules", name);
        mkdirSync(at, { recursive: true });
        writeFileSync(join(at, "package.json"), JSON.stringify({ name, version: "1.0.0", type: "module", exports: { types: "./index.d.ts", default: "./index.js" } }));
        writeFileSync(join(at, "index.d.ts"), types);
        writeFileSync(join(at, "index.js"), code);
    }
    return cwd;
}
export function built(packages, source, names, options) {
    const cwd = project(packages);
    writeFileSync(join(cwd, "main.ts"), source);
    return compile({}, { cwd, names, ...options });
}
