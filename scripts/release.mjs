// Makes the archives of a release and checks them as a user gets them. Publishes nothing. docs/release.md is the guide.
//   node scripts/release.mjs NEW_DIRECTORY [NODE...]
// A new user is played with this Node, and with each of the others: the paths of their programs `node`.
// The repositories tsonic, node-js, globals-js, libs and tsumo are beside this one.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { frontend, nodeLibrary } from "./inputs.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)), beside = name => join(root, "..", name);
const sources = /^(tsonic\.json|src\/[a-z0-9_/-]+\.(ts|mjs|rules\.json))$/;
const quiet = ["--ignore-scripts", "--no-audit", "--no-fund"];
// In the order of publishing, with the files that an archive can have besides package.json, LICENSE and README.md.
const packages = [
    { name: "@tsonic/node-js", folder: beside("node-js"), files: sources },
    { name: "@tsonic/globals-js", folder: beside("globals-js"), files: sources },
    { name: "@tsonic/json", folder: beside("libs/json"), files: sources },
    { name: "@tsonic/javascript", folder: root, files: /^(command\/[a-z]+\.mjs|libraries\/[a-z]+\.mjs|dist\/((index|build)\.\w+|index\.d\.ts|start\.mjs|LICENSE-tsonic\.md|runtime\/[a-z0-9-]+\.mjs|compiler\/platform\/([a-z]+\.js|package\.json)|compiler\/(manifest\.json|[a-z]+[0-9]*\.mjs|runtime\/[a-z0-9-]+\.mjs)))$/ },
    { name: "tsumo", folder: beside("tsumo"), files: /^(src\/command\/web\.mjs|layouts\/[\w/.-]+\.(html|xml|txt)|out\/js\/(\.tsonic|manifest\.json|[a-z]+[0-9]*\.mjs(\.map)?|runtime\/[a-z0-9-]+\.mjs))$/ },
    // It is not needed to use the others, so it can be published later or not at all.
    { name: "tsonic", folder: beside("tsonic/launcher"), files: /^(start|program)\.mjs$/ },
];

const environment = { ...process.env }, start = promisify(execFile);
async function run(cwd, program, ...words) {
    try {
        return (await start(program, words, { cwd, env: environment, encoding: "utf8", timeout: 300_000, maxBuffer: 2 ** 28 })).stdout;
    } catch (error) {
        throw new Error(`${program} ${words.join(" ")} in ${cwd} ended with ${error.code}\n${error.stdout}${error.stderr}`);
    }
}

function expect(actual, expected, what) {
    if (actual !== expected) throw new Error(`${what}\nexpected ${JSON.stringify(expected)}\nfound ${JSON.stringify(actual)}`);
}

function write(folder, files) {
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), text);
    }
}

async function commit(folder) {
    const changed = await run(folder, "git", "status", "--porcelain");
    if (changed !== "") throw new Error(folder + " has changes without a commit:\n" + changed);
    return (await run(folder, "git", "rev-parse", "HEAD")).trim();
}

// Packs a folder, checks what is in the archive, and gives its row.
async function pack({ name, files }, folder, output) {
    const [row] = JSON.parse((await run(folder, "npm", "pack", "--json", "--silent", "--pack-destination", output)).replace(/^[^]*?(?=^\[)/m, ""));
    expect(row.name, name, "The name of the package in " + folder);
    const paths = row.files.map(file => file.path);
    for (const path of ["package.json", "LICENSE", "README.md"]) if (!paths.includes(path)) throw new Error(`${name} has no ${path}`);
    const others = paths.filter(path => !/^(package\.json|LICENSE|README\.md)$/.test(path) && !files.test(path));
    if (others.length > 0) throw new Error(`${name} has files that nobody needs: ${others.join(", ")}`);
    // npm goes by the file in the archive.
    const archive = join(output, row.filename), manifest = JSON.parse(await run(folder, "tar", "xOf", archive, "package/package.json"));
    expect(`${manifest.name} ${manifest.version}`, `${row.name} ${row.version}`, "The package.json in the archive");
    for (const field of ["optionalDependencies", "peerDependencies"]) if (field in manifest) throw new Error(`${name} has ${field}, which no package needs`);
    if (manifest.private) throw new Error(name + " is private");
    for (const [other, version] of Object.entries(manifest.dependencies ?? {})) {
        if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${name} needs ${other} ${version}, which is no version`);
    }
    return { ...row, manifest, archive };
}

// A registry for npm, as after publishing: it has the archives that are made so far, with what their package.json says. So a
// package gets the others by the versions that stand in it. A request for any other package goes on to the registry `further`.
async function registry(rows, further) {
    const server = createServer((request, response) => {
        const path = decodeURIComponent(request.url), host = "http://" + request.headers.host;
        const file = rows.find(row => path === "/archives/" + row.filename);
        if (file !== undefined) return response.end(readFileSync(file.archive));
        const row = rows.find(row => path === "/" + row.name);
        if (row === undefined) return response.writeHead(302, { location: new URL(request.url.slice(1), further).href }).end();
        const { name, version, manifest, filename, integrity, shasum } = row;
        const dist = { tarball: host + "/archives/" + filename, integrity, shasum };
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ name, "dist-tags": { latest: version }, versions: { [version]: { ...manifest, dist } } }));
    });
    await new Promise(ready => server.listen(0, "127.0.0.1", ready));
    return server;
}

// Runs a program that has to fail, and gives what it writes about the error.
async function failure(cwd, program, ...words) {
    try {
        await start(program, words, { cwd, env: environment, encoding: "utf8", timeout: 300_000 });
    } catch (error) {
        return error.stdout + error.stderr;
    }
    throw new Error(`${program} ${words.join(" ")} in ${cwd} did not fail`);
}

async function program(at) {
    write(at, { "package.json": '{ "name": "user", "version": "1.0.0", "type": "module" }\n' });
    await run(at, "npm", "install", ...quiet, ...packages.map(row => row.name));
    const { version } = JSON.parse(readFileSync(join(at, "node_modules/@tsonic/javascript/package.json"), "utf8"));
    expect(await run(at, "npx", "tsonic-js", "--version"), `tsonic-js ${version}\n`, "The version of the command");
    expect(await run(at, "npx", "tsonic", "js", "--version"), `tsonic-js ${version}\n`, "The version through the command tsonic");
    await run(at, "npx", "tsonic-js", "new");
    await run(at, "npx", "tsonic-js", "check");
    // Both errors name the place in the source.
    write(at, { "src/main.ts": 'export function main(): void {\n    const count: int32 = "one";\n}\n' });
    const found = await failure(at, "npx", "tsonic-js", "check");
    if (!found.startsWith("src/main.ts:2:")) throw new Error("The message has no place:\n" + found);
    write(at, { "src/main.ts": 'function stop(): void {\n    throw new Error("stopped");\n}\n\nexport function main(): void { stop(); }\n' });
    await run(at, "npx", "tsonic-js", "build");
    const thrown = await failure(at, "node", "out/js/start.mjs");
    if (!/stopped[^]*src\/main\.ts:2:[^]*src\/main\.ts:5:/.test(thrown)) throw new Error("The error has no place in the source:\n" + thrown);
    write(at, { "src/main.ts": `import { readFileSync, writeFileSync } from "node:fs";
import { Math, console } from "js:globals";
import { parse, stringify } from "@tsonic/json";

type Item = { id: int64 };

export function main(): void {
    writeFileSync("note.txt", "two lines\\nin a file\\n");
    console.log(readFileSync("note.txt", "utf8"));
    const item = parse<Item>('{"id":9007199254740993}');
    console.log(stringify<Item>(item));
    console.log(\`\${Math.sqrt(16.0)}\`);
}
` });
    await run(at, "npx", "tsonic-js", "build");
    expect(await run(at, "node", "out/js/start.mjs"), 'two lines\nin a file\n\n{"id":9007199254740993}\n4\n', "The output of the program");
    write(at, { "load.mjs": 'import * as api from "@tsonic/javascript";\nconsole.log(typeof api.checkSource, typeof api.emitJavaScript);\n' });
    expect(await run(at, "node", "load.mjs"), "function function\n", "The programming interface");
}

// A library as the handbook makes it, and a program that uses it from its folder.
async function library(at) {
    const words = join(at, "words"), reader = join(at, "reader");
    for (const folder of [words, reader]) {
        // Give npm a project here even when the temporary directory is inside another package.
        write(folder, { "package.json": "{}\n" });
        await run(folder, "npm", "install", ...quiet, "--save-dev", "@tsonic/javascript");
    }
    await run(words, "npx", "tsonic-js", "new", "--library", "words");
    await run(words, "npm", "pkg", "set", "name=words", "version=0.1.0");
    write(words, { "src/index.ts": 'export function greet(name: string): string { return `Hello ${name}`; }\n' });
    await run(words, "npx", "tsonic-js", "check");
    await run(reader, "npm", "install", ...quiet, "@tsonic/globals-js", "../words");
    await run(reader, "npx", "tsonic-js", "new");
    write(reader, { "src/main.ts": `import { console } from "js:globals";
import { greet } from "words";

export function main(): void { console.log(greet("reader")); }
` });
    await run(reader, "npx", "tsonic-js", "build");
    expect(await run(reader, "node", "out/js/start.mjs"), "Hello reader\n", "The output of the program with a library");
}

async function site(at) {
    await run(at, "npx", "tsumo", "new", "site", "site");
    const folder = join(at, "site");
    write(folder, { "content/posts/first.md": '---\ntitle: "The first page"\n---\n\nA *small* site.\n' });
    await run(folder, "npx", "tsumo", "build");
    const page = readFileSync(join(folder, "public/posts/first/index.html"), "utf8");
    if (!page.includes("The first page") || !page.includes("<em>small</em>")) throw new Error("The page is wrong:\n" + page);
    if (!existsSync(join(folder, "public/index.html"))) throw new Error("The site has no first page");
}

if (process.argv.length < 3) throw new Error("Usage: node scripts/release.mjs NEW_DIRECTORY [NODE...]");
const output = resolve(process.argv[2]), work = mkdtempSync(join(tmpdir(), "tsonic-release-")), rows = [];
mkdirSync(output);
const server = await registry(rows, (await run(work, "npm", "config", "get", "registry")).trim());
try {
    // The receipt of `dist` has the content of these two folders. Here they have to be those whose commits are printed.
    expect(realpathSync(frontend), realpathSync(beside("tsonic")), "The folder of @tsonic/host");
    expect(nodeLibrary, realpathSync(beside("node-js")), "The folder of @tsonic/node-js");
    for (const folder of [beside("tsonic"), ...packages.map(row => row.folder)]) console.log(await commit(folder), folder.replace(/\/$/, ""));
    // A cache of its own, so that no archive of an earlier run is taken.
    environment.npm_config_registry = `http://127.0.0.1:${server.address().port}/`;
    environment.npm_config_cache = join(work, "cache");
    const [node, globals, json, compiler, generator, launcher] = packages;
    for (const row of [node, globals, json, compiler]) rows.push(await pack(row, row.folder, output));
    // tsumo is built by the packages of this release, from its commit.
    const tsumo = join(work, "tsumo");
    mkdirSync(tsumo);
    await run(generator.folder, "git", "archive", "--output", join(work, "tsumo.tar"), "HEAD");
    await run(tsumo, "tar", "xf", join(work, "tsumo.tar"));
    await run(tsumo, "npm", "install", "--no-package-lock", ...quiet);
    rows.push(await pack(generator, tsumo, output));
    rows.push(await pack(launcher, launcher.folder, output));
    const user = join(work, "user");
    await program(user);
    await library(join(work, "library"));
    await site(user);
    const path = environment.PATH;
    for (const [index, node] of process.argv.slice(3).entries()) {
        environment.PATH = dirname(resolve(node)) + delimiter + path;
        const other = join(work, "other" + index);
        mkdirSync(other);
        await program(other);
        console.log("A new user with Node", (await run(other, "node", "--version")).trim());
    }
    expect(readdirSync(output).length, rows.length, "The number of archives");
    console.log("");
    for (const row of rows) console.log(`${row.name} ${row.version}: ${row.entryCount} files, ${Math.round(row.size / 1000)} kB, ${Math.round(row.unpackedSize / 1000)} kB unpacked`);
    console.log("\nPublish in this order:");
    for (const row of rows) console.log("npm publish " + row.archive + (row.name === launcher.name ? "    # optional" : ""));
} finally {
    server.close();
    server.closeAllConnections();
    rmSync(work, { recursive: true });
}
