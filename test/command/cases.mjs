// Reads the cases of the command and runs them, each in a folder of its own.
//   == title    -- path (a file, until the next mark)    $ words, or $ node and a file that it runs    ! or > a line of an error or of the output    ... anything
//   = exit code    + path (a file that has to be there)    - path (one that must not)
//   ~ path target (a link)
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const marks = /^(== |~ |-- |\$ |! |> |= |\+ |- |\.\.\.$)/;

export function casesOf(text) {
    const cases = [];
    let step = null;
    for (const line of text.split("\n")) {
        const mark = marks.exec(line)?.[0].trim(), rest = line.slice((mark?.length ?? 0) + 1);
        if (mark === "==") cases.push({ title: rest, steps: [] });
        else if (mark === "$") cases.at(-1).steps.push(step = { run: rest.split(" "), out: "", error: "", open: false });
        else if (mark === "--") cases.at(-1).steps.push(step = { write: rest, text: "" });
        else if (mark === "+") cases.at(-1).steps.push(step = { read: rest, text: "" });
        else if (mark === "-") { cases.at(-1).steps.push({ absent: rest }); step = null; }
        else if (mark === "~") { cases.at(-1).steps.push({ link: rest.split(" ") }); step = null; }
        else if (mark === "!") step.error += rest + "\n";
        else if (mark === ">") step.out += rest + "\n";
        else if (mark === "...") step.open = true;
        else if (mark === "=") step.code = Number(rest);
        else if (step?.text !== undefined) step.text += line + "\n";
    }
    // The empty line before the next title belongs to no file.
    for (const { steps } of cases) if (steps.at(-1).text !== undefined) steps.at(-1).text = steps.at(-1).text.replace(/\n\n$/, "\n");
    return cases;
}

export function execute(program, words, folder, options = [], env = process.env) {
    return new Promise((done, fail) => {
        const child = spawn(process.execPath, [...options, program, ...words], { cwd: folder, env }), out = [], error = [];
        child.stdout.on("data", part => out.push(part));
        child.stderr.on("data", part => error.push(part));
        child.on("error", fail);
        child.on("close", code => done({ code, out: Buffer.concat(out).toString(), error: Buffer.concat(error).toString() }));
    });
}

// Runs the steps. `compare(actual, expected, what)` is called for each result.
export async function exercise(program, { steps }, folder, compare) {
    await mkdir(folder, { recursive: true });
    for (const step of steps) {
        if (step.write !== undefined) {
            await mkdir(dirname(join(folder, step.write)), { recursive: true });
            await writeFile(join(folder, step.write), step.text);
        } else if (step.link !== undefined) {
            await mkdir(dirname(join(folder, step.link[0])), { recursive: true });
            await symlink(step.link[1], join(folder, step.link[0]));
        } else if (step.read !== undefined) compare(await readFile(join(folder, step.read), "utf8"), step.text, step.read);
        else if (step.absent !== undefined) compare(existsSync(join(folder, step.absent)), false, step.absent);
        else {
            const [first, ...rest] = step.run, other = first === "node";
            const { code, out, error } = await execute(other ? rest[0] : program, other ? rest.slice(1) : step.run, folder);
            const cut = text => step.open ? text.slice(0, step.error.length) : text;
            compare({ code, out, error: cut(error) }, { code: step.code, out: step.out, error: step.error }, step.run.join(" "));
        }
    }
}
