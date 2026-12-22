import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const driver = fileURLToPath(new URL("driver.js", import.meta.resolve("@tsonic/javascript")));

export function sandbox(files = {}) {
    const parent = resolve(process.env.TSONIC_CASE_DIR || process.env.TMPDIR || ".temp");
    mkdirSync(parent, { recursive: true });
    const cwd = mkdtempSync(join(parent, "tsonic-js-"));
    write(cwd, "package.json", '{"type":"module","private":true}');
    for (const [file, text] of Object.entries(files)) write(cwd, file, text);
    return cwd;
}

export function write(cwd, file, text) {
    writeFileSync(join(cwd, file), text, { flag: "wx" });
}

export function run(cwd, args, { env = {}, status = 0 } = {}) {
    const result = spawnSync(process.execPath, args, {
        cwd, timeout: 15000, encoding: "utf8", env: { ...process.env, FAIL_OBSERVATION: "0", ...env },
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, args.join(" ") + "\n" + result.stdout + result.stderr);
    if (status === 0) assert.equal(result.stderr, "");
    if (process.env.TSONIC_CASE_DIR && existsSync(join(cwd,"case.json"))) {
        const { NODE_V8_COVERAGE, ...overrides } = env;
        const row = {args, env:overrides, coverage:Boolean(NODE_V8_COVERAGE), status,
            stdout:result.stdout, stderr:result.stderr.replaceAll(cwd, "<project>")};
        appendFileSync(join(cwd,"runs.jsonl"),JSON.stringify(row)+"\n");
    }
    return result;
}

let serial = 0;

// Run real files so a worker never inherits --input-type or a test runner.
export function execute(cwd, source, worker = false, options) {
    const file = "run" + serial++ + ".mjs";
    write(cwd, file, source);
    if (!worker) return run(cwd, [file], options);
    const launch = "launch" + serial++ + ".mjs";
    write(cwd, launch, 'import { Worker } from "node:worker_threads";\n' +
        'new Worker(new URL("./' + file + '", import.meta.url));\n');
    return run(cwd, [launch], options);
}

export function compile(files, options = {}) {
    const { cwd = sandbox(files), root = "main.ts", names, worker, contracts, bindings, reject } = options;
    const args = [driver];
    if (worker) args.push("--worker");
    if (contracts) {
        write(cwd, "contracts.json", JSON.stringify({ modules: contracts }));
        args.push("--contracts", "contracts.json");
    }
    if (bindings) {
        write(cwd, "providers.json", JSON.stringify({ bindings }));
        args.push("--providers", "providers.json");
    }
    args.push("--out", "out", names ? "--library" : "--app", root);
    for (const name of names ?? []) args.push("--export", name);
    args.push(...Object.keys(files).filter(file => file !== root));
    const { stdout, stderr } = run(cwd, args, { status: reject ? 1 : 0 });
    if (process.env.TSONIC_CASE_DIR) {
        write(cwd,"case.json",JSON.stringify({root, files:[root,...Object.keys(files).filter(f=>f!==root)],
            names, worker:!!worker, contracts, bindings, accepted:!reject, diagnostic:stderr}));
    }
    const out = join(cwd, "out");
    if (reject) {
        assert.equal(stdout, "");
        assert.equal(existsSync(out), false);
        assert.match(stderr, reject);
        return { cwd, stderr };
    }
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
    assert.equal(manifest.profile, worker ? "NodeWorker" : "Node");
    assert.equal(manifest.launcher, names ? null : "start.mjs");
    const modules = readdirSync(out).filter(file => /^module\d+\.mjs$/.test(file));
    assert.ok(modules.length > 0);
    const launchers = names ? [] : worker ? ["start.mjs", "worker.mjs"] : ["start.mjs"];
    assert.deepEqual(readdirSync(out).sort(), [...modules, ...launchers, "manifest.json"].sort());
    assert.deepEqual(stdout.trim().split("\n").sort(), [...modules, ...launchers].map(file => join(out, file)).sort());
    return { cwd, modules, manifest, worker };
}

export function inert({ cwd, modules, worker }) {
    for (const dynamic of [false, true]) {
        const loads = modules.map(file => dynamic
            ? 'await import("./out/' + file + '");'
            : 'import "./out/' + file + '";');
        assert.equal(execute(cwd, loads.join("\n"), worker).stdout, "");
    }
}

export function exercise({ cwd, manifest, worker }, body) {
    const path = "./out/" + manifest.entries[0].module;
    const script = 'import assert from "node:assert/strict";\nimport * as api from "' + path + '";\n' + body;
    assert.equal(execute(cwd, script, worker).stdout, "");
}
