// Reference libraries submit their complete set of clients once. Build the reader in the frontend
// checkout, where its test modules and the bootstrap compiler have the same version.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { described } from "../../scripts/first-command.mjs";
import { accepted, collect } from "../../scripts/project.mjs";

export function collectUses(root, clients) {
    const cwd = process.env.TSONIC_ROOT ?? resolve(root, "../tsonic");
    return JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), root], {
        cwd, input: JSON.stringify(clients), encoding: "utf8", timeout: 300000, maxBuffer: 16 * 1024 * 1024,
    }));
}

async function uses(root, clients) {
    const { compileClient } = await import(pathToFileURL(resolve("bootstrap/client.mjs")));
    const api = await compileClient("test/cases/uses.tsonic.ts", { roots: ["src/index.ts"] });
    const { name } = JSON.parse(readFileSync(join(root, "tsonic.json"), "utf8"));
    const files = new Map();
    function source(instance, module) {
        if (instance !== name) return null;
        if (!files.has(module)) {
            const path = join(root, "src", module), bytes = readFileSync(path);
            const rules = path.replace(/\.ts$/, ".rules.json");
            const named = existsSync(rules) ? { text: bytes.toString(), rules: JSON.parse(readFileSync(rules, "utf8")) } : null;
            files.set(module, { instance, module, bytes, named });
        }
        return files.get(module);
    }
    const library = (_, key) => key.startsWith(name) ? source(name, key.slice(name.length) + ".ts") : null;
    const others = (project, rows) => described(api, project, rows);
    const found = new Map();
    for (const text of clients) {
        const main = { instance: "client", module: "main.ts", bytes: Buffer.from(text), named: null };
        const project = await collect(api, true, [main], { source, library, others });
        const program = accepted(api, project);
        for (const use of api.clientUses(program, main.instance)) {
            if (use.instance === name) found.set(JSON.stringify(use), use);
        }
    }
    return [...found.values()];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const clients = JSON.parse(readFileSync(0, "utf8"));
    process.stdout.write(JSON.stringify(await uses(process.argv[2], clients)));
}
