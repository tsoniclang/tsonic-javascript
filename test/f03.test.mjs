import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { calls, check } from "./support/checked.mjs";
import { compile, execute, exercise, inert, run } from "./support/project.mjs";
import { application, fixture, observationContract, sources } from "./support/recorder.mjs";

const observed = ["observe", 42, 1, 5, 8];
const trace = [observed, ["closed"]];
const failure = { FAIL_OBSERVATION: "1" };

function events(output) {
    return output.trim().split("\n").map(row => JSON.parse(row));
}

test("F03 has two distinct calls sharing exactly one width-4 entry", () => {
    const files = sources();
    const program = check(files, [observationContract(files["events.ts"])]);
    const uses = calls(program, "readSamples");
    assert.equal(uses.length, 2);
    assert.ok(!uses[0].node.same(uses[1].node));
    assert.ok(uses[0].entry.same(uses[1].entry));
    const selected = program.entry(uses[0].entry).value();
    assert.equal(selected.typeArgumentCount(), 1);
    assert.equal(program.type(selected.typeArgument(0)).value().staticLow(), 4);
});

// Count actual function entries, independently of what the recorder prints.
// Worker scripts have their own coverage files. Each outer range counts calls.
function launch({ cwd }, fail) {
    const coverage = mkdtempSync(join(cwd, "counts-"));
    const env = { NODE_V8_COVERAGE: coverage, ...(fail ? failure : {}) };
    const result = run(cwd, ["out/start.mjs"], { status: fail ? 1 : 0, env });
    assert.deepEqual(events(result.stdout), trace);
    if (fail) assert.match(result.stderr, /Error: observation failed/);
    const functions = [];
    const prefix = pathToFileURL(join(cwd, "out", "module")).href;
    for (const file of readdirSync(coverage)) {
        const data = JSON.parse(readFileSync(join(coverage, file), "utf8"));
        for (const unit of data.result) if (unit.url.startsWith(prefix)) functions.push(...unit.functions);
    }
    for (const [name, count] of [["main", 1], ["readSamples", 2], ["read", 8]]) {
        const actual = functions.filter(f => f.functionName === name).map(f => f.ranges[0].count);
        assert.deepEqual(actual, [count], name);
    }
}

for (const worker of [false, true]) {
    const profile = worker ? "worker" : "main";
    test("F03 " + profile + " loads silently and runs once", () => {
        const output = application(sources(), { worker });
        assert.deepEqual(output.manifest.bindings.map(row => row.symbol).sort(), ["closed", "observe"]);
        inert(output);
        launch(output, false);
    });

    test("F03 " + profile + " cleans up before propagating the original failure", () => {
        const output = application(sources(), { worker });
        const result = execute(output.cwd, `
            import assert from "node:assert/strict";
            import { failure, events } from "./events.mjs";
            await assert.rejects(import("./out/start.mjs"), error => error === failure);
            assert.deepEqual(events, ${JSON.stringify(trace)});
        `, worker, { env: failure });
        assert.deepEqual(events(result.stdout), trace);
        launch(output, true);
    });

    test("a " + profile + " library stays inert and only loads its provider on the qualified thread", () => {
        const output = application(sources(), { worker, names: ["main"] });
        inert(output);
        const path = "./out/" + output.manifest.entries[0].module;
        const result = execute(output.cwd, 'import { main } from "' + path + '"; main();', worker);
        assert.deepEqual(events(result.stdout), trace);
    });
}

test("source admission succeeds independently of provider availability, revision and profile", () => {
    const files = sources();
    check(files, [observationContract(files["events.ts"])]);
    for (const options of [{ missing: true }, { stale: true }, { profileWorker: true }, { worker: true, profileWorker: false }]) {
        application(files, { ...options, reject: /JS_PROVIDER/ });
    }
});

test("a local conversion shadows the intrinsic", () => {
    const files = sources();
    files["fixtures.ts"] += "\nfunction float32(n: uint32): float32 { return 99; }\n";
    const { cwd } = application(files);
    assert.deepEqual(events(run(cwd, ["out/start.mjs"]).stdout), [["observe", 42, 99, 99, 8], ["closed"]]);
});

test("removing @drop removes exactly the close event", () => {
    const files = sources();
    files["fixtures.ts"] = files["fixtures.ts"].replace("@drop", "");
    const { cwd } = application(files);
    assert.deepEqual(events(run(cwd, ["out/start.mjs"]).stdout), [observed]);
});

test("conflicting generic actuals fail before emission", () => {
    const files = sources();
    files["main.ts"] = files["main.ts"].replace("advance(pixel.red);", "same(pixel.red, source.count);") +
        "\nfunction same<T>(left: T, right: T): void {}\n";
    application(files, { reject: /main\.ts:\d+:\d+ CALL06/ });
});

function matrix(width) {
    const files = sources();
    files["matrix.ts"] = fixture("matrix.ts");
    files["product.ts"] = fixture("product.ts");
    files["main.ts"] = 'import { Matrix } from "./matrix.js";\n' + files["main.ts"] +
        `\nfunction multiply(left: Matrix<2, 3>, right: Matrix<${width}, 4>): Matrix<2, 4> { return left * right; }\n`;
    return files;
}

test("B08/C03 checks operator dimensions in unused code in the application closure", () => {
    const { cwd } = application(matrix(3));
    assert.deepEqual(events(run(cwd, ["out/start.mjs"]).stdout), trace);
    application(matrix(4), { reject: /main\.ts:\d+:\d+ CALL06/ });
});

test("C03 executes the operator through the two-module cycle and leaves both operands unchanged", () => {
    const files = {
        "matrix.ts": fixture("matrix.ts"),
        "product.ts": fixture("product.ts"),
        "main.ts": `
            import { Matrix } from "./matrix.js";
            export function multiply(left: Matrix<2, 3>, right: Matrix<3, 4>): Matrix<2, 4> {
                return left * right;
            }`,
    };
    const output = compile(files, { names: ["multiply"] });
    exercise(output, `
        const matrix = rows => ({cells: rows.map(row => Float32Array.from(row))});
        const rows = m => m.cells.map(row => Array.from(row));
        const a = [[1, 2, 3], [4, 5, 6]];
        const b = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]];
        const left = matrix(a), right = matrix(b);
        assert.deepEqual(rows(api.multiply(left, right)), [[38, 44, 50, 56], [83, 98, 113, 128]]);
        assert.deepEqual(rows(left), a);
        assert.deepEqual(rows(right), b);
    `);
});

test("reached provider effects cannot be evaluated or replaced with runtime fallback", () => {
    for (const direct of [true, false]) {
        const files = {
            "events.ts": sources()["events.ts"],
            "main.ts": `
                import { observe } from "./events.js";
                function invoke(): int32 { observe(1, 0, 0, 0); return 42; }
                function forward(): int32 { return invoke(); }
                export function main(): void { comptime(${direct ? "invoke" : "forward"}()); }
            `,
        };
        application(files, { reject: /main\.ts:\d+:\d+ CONST03/ });
    }
});
