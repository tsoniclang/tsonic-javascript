// Makes the archives of a release and checks them as a user gets them. Publishes nothing. docs/release.md is the guide.
//   node scripts/release.mjs NEW_DIRECTORY
// The repositories tsonic, node-js, globals-js and tsumo are beside this one.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), beside = name => join(root, "..", name);
const library = /^(tsonic\.json|src\/[a-z/-]+\.(ts|mjs|rules\.json))$/;
// In the order of publishing, with the files that an archive can have besides package.json, LICENSE and README.md.
const packages = [
    { name: "@tsonic/node-js", folder: beside("node-js"), files: library },
    { name: "@tsonic/globals-js", folder: beside("globals-js"), files: library },
    { name: "@tsonic/javascript", folder: root, files: /^(command\/[a-z]+\.mjs|libraries\/[a-z]+\.mjs|dist\/((index|build)\.\w+|index\.d\.ts|LICENSE-tsonic\.md|runtime\/[a-z0-9-]+\.mjs|(compiler|command)\/(\.tsonic|manifest\.json|[a-z]+[0-9]*\.mjs|runtime\/[a-z0-9-]+\.mjs)))$/ },
    { name: "tsumo", folder: beside("tsumo"), files: /^(src\/command\/web\.mjs|layouts\/[\w/.-]+\.(html|xml|txt)|out\/js\/(\.tsonic|manifest\.json|[a-z]+[0-9]*\.mjs|runtime\/[a-z0-9-]+\.mjs))$/ },
];

function run(cwd, program, ...words) {
    const { error, status, stdout, stderr } = spawnSync(program, words, { cwd, encoding: "utf8", timeout: 300_000, maxBuffer: 2 ** 28 });
    if (error) throw error;
    if (status !== 0) throw new Error(`${program} ${words.join(" ")} in ${cwd} ended with ${status}\n${stdout}${stderr}`);
    return stdout;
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

function commit(folder) {
    const changed = run(folder, "git", "status", "--porcelain");
    if (changed !== "") throw new Error(folder + " has changes without a commit:\n" + changed);
    return run(folder, "git", "rev-parse", "HEAD").trim();
}

// Packs a folder, checks what is in the archive, and gives its row.
function pack({ name, files }, folder, output) {
    const [row] = JSON.parse(run(folder, "npm", "pack", "--json", "--silent", "--pack-destination", output).replace(/^[^]*?(?=^\[)/m, ""));
    expect(row.name, name, "The name of the package in " + folder);
    const paths = row.files.map(file => file.path);
    for (const path of ["package.json", "LICENSE", "README.md"]) if (!paths.includes(path)) throw new Error(`${name} has no ${path}`);
    const others = paths.filter(path => !/^(package\.json|LICENSE|README\.md)$/.test(path) && !files.test(path));
    if (others.length > 0) throw new Error(`${name} has files that nobody needs: ${others.join(", ")}`);
    const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    if (manifest.private) throw new Error(name + " is private");
    for (const [other, version] of Object.entries(manifest.dependencies ?? {})) {
        if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${name} needs ${other} ${version}, which is no version`);
    }
    return { ...row, archive: join(output, row.filename) };
}

function program(at, archives) {
    write(at, { "package.json": '{ "name": "user", "version": "1.0.0", "type": "module" }\n' });
    // The only network that is needed is for the packages of others.
    run(at, "npm", "install", "--ignore-scripts", "--no-audit", "--no-fund", ...archives);
    const { version } = JSON.parse(readFileSync(join(at, "node_modules/@tsonic/javascript/package.json"), "utf8"));
    expect(run(at, "npx", "tsonic-js", "--version"), `tsonic-js ${version}\n`, "The version of the command");
    run(at, "npx", "tsonic-js", "new");
    run(at, "npx", "tsonic-js", "check");
    write(at, { "src/main.ts": `import { readFileSync, writeFileSync } from "node:fs";
import { Math, console } from "js:globals";

export function main(): void {
    writeFileSync("note.txt", "two lines\\nin a file\\n");
    console.log(readFileSync("note.txt", "utf8"));
    console.log(\`\${Math.sqrt(16.0)}\`);
}
` });
    run(at, "npx", "tsonic-js", "build");
    expect(run(at, "node", "out/js/start.mjs"), "two lines\nin a file\n\n4\n", "The output of the program");
    write(at, { "load.mjs": 'import * as api from "@tsonic/javascript";\nconsole.log(typeof api.checkSource, typeof api.emitJavaScript);\n' });
    expect(run(at, "node", "load.mjs"), "function function\n", "The programming interface");
}

function site(at) {
    run(at, "npx", "tsumo", "new", "site", "site");
    const folder = join(at, "site");
    write(folder, { "content/posts/first.md": '---\ntitle: "The first page"\n---\n\nA *small* site.\n' });
    run(folder, "npx", "tsumo", "build");
    const page = readFileSync(join(folder, "public/posts/first/index.html"), "utf8");
    if (!page.includes("The first page") || !page.includes("<em>small</em>")) throw new Error("The page is wrong:\n" + page);
    if (!existsSync(join(folder, "public/index.html"))) throw new Error("The site has no first page");
}

if (process.argv.length !== 3) throw new Error("Usage: node scripts/release.mjs NEW_DIRECTORY");
const output = resolve(process.argv[2]), work = mkdtempSync(join(tmpdir(), "tsonic-release-"));
mkdirSync(output);
try {
    for (const folder of [beside("tsonic"), ...packages.map(row => row.folder)]) console.log(commit(folder), folder.replace(/\/$/, ""));
    const rows = packages.slice(0, 3).map(row => pack(row, row.folder, output));
    // tsumo is built by the archives of this release, from its commit.
    const tsumo = join(work, "tsumo");
    mkdirSync(tsumo);
    run(packages[3].folder, "git", "archive", "--output", join(work, "tsumo.tar"), "HEAD");
    run(tsumo, "tar", "xf", join(work, "tsumo.tar"));
    run(tsumo, "npm", "install", "--no-save", "--ignore-scripts", "--no-audit", "--no-fund", ...rows.map(row => row.archive));
    rows.push(pack(packages[3], tsumo, output));
    const user = join(work, "user");
    program(user, rows.map(row => row.archive));
    site(user);
    expect(readdirSync(output).length, rows.length, "The number of archives");
    console.log("");
    for (const row of rows) console.log(`${row.name} ${row.version}: ${row.entryCount} files, ${Math.round(row.size / 1000)} kB, ${Math.round(row.unpackedSize / 1000)} kB unpacked`);
    console.log("\nPublish in this order:");
    for (const row of rows) console.log("npm publish " + row.archive);
} finally {
    rmSync(work, { recursive: true });
}
