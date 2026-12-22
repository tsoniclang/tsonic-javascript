import assert from "node:assert/strict";
import { test } from "node:test";
import { field, Program, target } from "./program/build.mjs";
import { run } from "./program/run.mjs";
import { Failure, outcome, Writer } from "./program/writer.mjs";

// A log whose text is assigned to report something, and a part that reports its number when it is released.
function parts(program) {
    const log = program.record("Log", { text: program.int32 });
    const part = program.record("Part", { log: [log, "change"], number: program.int32 });
    const hook = program.code(), it = hook.input(part, "change");
    const number = hook.copy(hook.temporary(program.int32), [it, target(part), field(1, program.int32)]);
    hook.write([it, target(part), field(0, log), target(log), field(0, program.int32)], number);
    const end = hook.done("end");
    program.cleanup(part, [], end);
    const task = program.task(program.int32);
    program.cleanup(task);
    return { log, part, task };
}

test("random scopes release what they own on every way out", async () => {
    const program = new Program(), types = parts(program), bodies = [];
    for (let seed = 1; seed <= 300; seed += 1) {
        const code = program.code(), body = new Writer(program, types, code, seed).body();
        code.done("run" + seed, body.out);
        bodies.push([seed, body]);
    }
    const { api, text } = await run(program), kinds = new Map();
    for (const [seed, body] of bodies) for (let choice = 0; choice < 32; choice += 1) {
        const switches = [0, 1, 2, 3].map(bit => choice >> bit & 1), broken = choice >= 16;
        const wanted = body.interpret(switches, broken), trace = [];
        const log = { set text(value) { trace.push(value); } };
        const part = number => ({ log, number });
        const task = number => ({ close() { trace.push(number); if (broken) throw new Failure("closing " + number); } });
        const found = outcome(trace, () => api["run" + seed](log, ...switches, task, part(100), part(101), task(200), part(103), task(204)));
        if (found !== wanted) assert.fail("seed " + seed + " with " + switches + (broken ? " broken" : "") + "\nwanted " + wanted + "\nfound  " + found + "\n" + printed(text, "run" + seed));
        const kind = wanted.replace(/^.* /, "").replace(/\d+/, "");
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    for (const kind of ["end", "failure"]) assert.ok(kinds.get(kind) > 500, JSON.stringify([...kinds]));
});

// Runs a task or a sequence. It is closed at the suspension with the number `last`.
async function drive(form, body, switches, broken, last, start) {
    const trace = [];
    let waiting = null, count = 0;
    const gate = number => ({ take(receive) { waiting = { number, receive }; }, close() { trace.push("c" + number); } });
    const log = { set text(value) { trace.push(value); } }, part = number => ({ log, number });
    const task = number => ({ close() { trace.push(number); if (broken) throw new Failure("closing " + number); } });
    const inputs = [log, ...switches, task, ...form === "task" ? [gate] : [], part(100), part(101), task(200), part(103), task(204)];
    let running;
    const finish = action => {
        try { const end = action(); return trace.join(" ") + " " + end; } catch (error) {
            if (error.message === "SuspendingClose") return trace.join(" ") + " suspending";
            if (!(error instanceof Failure) && !(error instanceof RangeError)) throw error;
            return trace.join(" ") + " " + (error.message.startsWith("closing") ? error.message : "failure");
        }
    };
    if (form === "sequence") return finish(() => {
        const sequence = start(...inputs);
        trace.push("y0");
        for (let position = 1; ; position += 1) {
            if (position === last) return sequence.return().done ? "closed" : "suspending";
            const { done, value } = sequence.next();
            if (done) return "end";
            trace.push("y" + value);
        }
    });
    running = start(...inputs);
    while (waiting !== null) {
        const { number, receive } = waiting;
        waiting = null;
        if ((count += 1) === last) return finish(() => { running.close(); return "closed"; });
        const fails = switches[body.waits.get(number)] > 0;
        receive(fails ? { ok: false, value: new Failure("waiting") } : { ok: true, value: 7 });
    }
    const result = await new Promise(done => running.take(done));
    return finish(() => { if (!result.ok) throw result.value; return "end"; });
}

for (const form of ["task", "sequence"]) test("a random " + form + " releases what it owns when it ends, fails or is closed", async () => {
    const program = new Program(), types = parts(program), bodies = [];
    for (let seed = 1; seed <= 200; seed += 1) {
        const code = program.code(), body = new Writer(program, types, code, seed, form).body();
        code.done("run" + seed, body.out);
        bodies.push([seed, body]);
    }
    const { api, text } = await run(program), kinds = new Map();
    for (const [seed, body] of bodies) for (let choice = 0; choice < 32; choice += 1) for (const last of [-1, 1, 2, 3, 5]) {
        const switches = [0, 1, 2, 3].map(bit => choice >> bit & 1), broken = choice >= 16;
        const wanted = body.interpret(switches, broken, last);
        const found = await drive(form, body, switches, broken, last, api["run" + seed]);
        if (found !== wanted) assert.fail(form + " " + seed + " with " + switches + (broken ? " broken" : "") + " closed at " + last + "\nwanted " + wanted + "\nfound  " + found + "\n" + printed(text, "run" + seed));
        const kind = wanted.replace(/^.* /, "").replace(/\d+/, "");
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    for (const kind of ["end", "failure", "closed"]) assert.ok(kinds.get(kind) > 500, JSON.stringify([...kinds]));
});

function printed(text, name) { return new RegExp("function\\*? " + name + "\\([^]*?\\n}").exec(text)?.[0]; }
