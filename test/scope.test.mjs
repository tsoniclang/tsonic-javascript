import assert from "node:assert/strict";
import { test } from "node:test";
import { field, Program, target } from "./program/build.mjs";
import { random, run } from "./program/run.mjs";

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

class Left { constructor(kind, mark) { this.kind = kind; this.mark = mark; } }
class Failure extends Error {}
// The body is closed at the operation that waits.
class Closed {}

// Writes a random body with scopes and owners. While it writes, it does the work of verify: it knows which owners
// each scope has at each point, and lists what every way out releases. The interpreter does not use these lists:
// it looks at what each scope owns when it ends.
class Writer {
    constructor(program, types, code, seed, form = "ordinary") {
        this.form = form; code.suspends(form); this.waits = new Map();
        this.program = program; this.types = types; this.code = code;
        this.rooted = seed % 2 === 0;
        const source = random(seed);
        this.pick = count => source.next().value % count;
        this.exits = []; this.flags = []; this.previous = new Map(); this.open = new Set();
        this.scopes = [];           // { mark, owners: [{ slot, type, flag }], barrier }
        this.steps = [];
        this.tick = 0;
    }

    step(action) { this.steps.push(action); }
    gather(write) { const outside = this.steps; this.steps = []; write(); const inside = this.steps; this.steps = outside; return inside; }

    releases(scope) {
        return [...scope.owners].reverse().map(owner => ({ place: [owner.slot], type: owner.type, ...owner.flag === undefined ? {} : { flag: owner.flag } }));
    }
    // One exit for each scope from the inner one up to where the edge ends.
    exit(operation, way, until = -1) {
        for (let depth = this.scopes.length - 1; depth > until; depth -= 1) {
            const scope = this.scopes[depth];
            this.exits[scope.mark].push([operation, way, this.releases(scope)]);
        }
    }
    // The scopes inside the innermost written `try`.
    handler() { return Math.max(this.scopes.findLastIndex(scope => scope.barrier), 0) - 1; }
    closes(owners) { return owners.some(owner => owner.type === this.types.task); }
    // In a finalizer that runs while the body is closed, an error passes the handlers around.
    fails(operation) { this.exit(operation, "failed", this.finalizing && this.form !== "ordinary" ? -1 : this.handler()); }
    // The releases at this operation can fail: the scopes around those that end see it.
    released(operation, ended, depth) {
        if (!this.closes(ended)) return;
        for (let place = depth; place > this.handler(); place -= 1) {
            const scope = this.scopes[place];
            this.exits[scope.mark].push([operation, "released", this.releases(scope)]);
        }
    }

    // Reports a number, and can fail if the input with this position is one.
    report() {
        const { code, types: { log }, program: { int32 } } = this, value = this.tick += 1;
        const number = code.compute(code.temporary(int32), "Subtract", value, 0), last = code.last();
        this.fails(last);
        code.write([this.log, target(log), field(0, int32)], number);
        this.step(run => run.trace.push(value));
    }
    fail() {
        const { code, program: { int32 } } = this, which = this.pick(4);
        code.write([this.sink], code.compute(code.temporary(int32), "Add", [this.switches[which]], 2147483647));
        // The write follows the addition, which is the operation that fails.
        this.fails(code.last() - 1);
        this.step(run => { if (run.switches[which] > 0) throw new Failure("Add"); });
    }

    // Waits for a task that can fail, or gives a value to the reader of the sequence.
    wait() {
        const { code, program: { int32 } } = this, which = this.pick(4), number = this.tick += 1, value = code.temporary(int32);
        this.waits.set(number, which);
        if (this.form === "sequence") {
            code.compute(value, "Subtract", number, 0);
            this.fails(code.last());
            this.closed(code.yield(value));
        } else {
            code.compute(value, "Subtract", number, 0);
            this.fails(code.last());
            const task = code.callValue(this.gate, [value], code.temporary(this.types.task));
            this.fails(code.last());
            if (this.pick(2) === 0) {
                const operation = code.await(task);
                this.fails(operation);
                this.closed(operation);
            } else {
                const result = code.temporary(int32), operation = code.await(task, result);
                this.fails(operation);
                this.closed(operation);
                code.write([this.sink], result);
            }
        }
        this.step(run => run.wait(number, this.form === "sequence" ? 0 : run.switches[which]));
    }
    // Closing leaves all scopes and enters no handler.
    closed(operation) { this.exit(operation, "closed"); }

    // A new owner in the current scope, from the host.
    acquire() {
        const { code } = this, number = 300 + (this.tick += 1), slot = code.local(this.types.task), here = this.here();
        const task = code.callValue(this.make, [{ constant: this.program.number(number) }], code.temporary(this.types.task));
        this.fails(code.last());
        code.write([slot], task);
        here.owners.push({ slot, type: this.types.task });
        this.step(run => run.own(here.mark, slot, number));
    }

    here() { return this.scopes.at(-1); }
    // An owner that can be moved here: not from outside of a loop or a `try`, and not one with a flag.
    movable() {
        const result = [];
        for (let depth = this.scopes.length - 1; depth >= this.limit; depth -= 1) {
            for (const owner of this.scopes[depth].owners) if (owner.flag === undefined) result.push([this.scopes[depth], owner]);
        }
        return result;
    }
    // Moves an owner to a new variable, or to one that has an owner already.
    move() {
        const from = this.movable();
        if (from.length === 0) return;
        const { code } = this, [old, owner] = from[this.pick(from.length)], here = this.here();
        // In a branch the order of the owners outside must stay: only `Either` could tell two orders apart.
        const targets = from.filter(([scope, other]) => other !== owner && other.type === owner.type && this.scopes.indexOf(scope) >= this.branch);
        const value = code.move(code.temporary(owner.type), [owner.slot]);
        old.owners.splice(old.owners.indexOf(owner), 1);
        if (targets.length > 0 && this.pick(3) === 0) {
            const [scope, next] = targets[this.pick(targets.length)];
            code.write([next.slot], value);
            const write = code.last(), { flag, ...plain } = next;
            this.previous.set(write, [{ place: [next.slot], type: next.type }]);
            scope.owners.splice(scope.owners.indexOf(next), 1);
            scope.owners.push(plain);
            this.released(write, [next], this.scopes.length - 1);
            this.step(run => { const last = run.take(next.slot); run.own(scope.mark, next.slot, run.take(owner.slot)); run.release(last); });
            return;
        }
        const slot = code.local(owner.type);
        code.write([slot], value);
        here.owners.push({ slot, type: owner.type });
        this.step(run => run.own(here.mark, slot, run.take(owner.slot)));
    }

    scope(depth) {
        const { code } = this;
        let mark;
        const inside = this.gather(() => {
            code.scope(own => {
                mark = own;
                this.exits[mark] ??= [];
                const before = code.last();
                this.scopes.push({ mark, owners: [], barrier: false });
                const ends = this.block(depth);
                this.finish(ends, before);
            });
        });
        if (!this.ended) this.open.add(code.last());
        this.step(run => run.scope(mark, inside));
        return this.ended;
    }
    // The end of a scope: its last operation has completed.
    finish(ends) {
        const scope = this.here(), last = this.code.last();
        this.ended = ends;
        if (ends) {
            this.exits[scope.mark].push([last, "completed", this.releases(scope)]);
            this.released(last, scope.owners, this.scopes.length - 2);
        }
        this.scopes.pop();
    }

    snapshot() { return this.scopes.map(scope => [...scope.owners]); }
    restore(state) { this.scopes.forEach((scope, position) => { scope.owners = [...state[position]]; }); }

    choose(depth) {
        const { code, program: { truth } } = this, which = this.pick(4), before = this.snapshot(), branch = this.branch;
        this.branch = this.scopes.length;
        let yes, no, first, second, firstEnds, secondEnds;
        const test = code.compare(code.temporary(truth), "equal", [this.switches[which]], 1);
        code.choose([test], () => { yes = this.gather(() => { firstEnds = this.block(depth); }); first = this.snapshot(); }, () => {
            this.restore(before);
            const limit = this.limit;
            this.limit = this.scopes.length;     // only the first side moves owners from outside
            no = this.gather(() => { secondEnds = this.block(depth); });
            this.limit = limit;
            second = this.snapshot();
        });
        this.branch = branch;
        const choose = code.last();
        this.step(run => run.all(run.switches[which] === 1 ? yes : no));
        if (!firstEnds && !secondEnds) { this.open.add(choose); return false; }
        if (!firstEnds) { this.restore(second); return true; }
        if (!secondEnds) { this.restore(first); return true; }
        this.join(choose, first, second);
        return true;
    }
    // An owner that only one side has gets a flag.
    join(choose, first, second) {
        this.scopes.forEach((scope, position) => {
            const left = first[position], right = second[position], result = [];
            for (const owner of [...right, ...left.filter(owner => !right.some(other => other.slot === owner.slot))]) {
                const inFirst = left.find(other => other.slot === owner.slot), inSecond = right.find(other => other.slot === owner.slot);
                if (inFirst && inSecond && inFirst.flag === inSecond.flag) { result.push(inFirst); continue; }
                if (inFirst?.flag !== undefined) {
                    // The first side has a flag of its own. The other one sets or clears it.
                    this.flags[inFirst.flag][inSecond ? "set" : "clear"].push([choose, "no"]);
                    result.push(inFirst);
                    continue;
                }
                if (inSecond?.flag !== undefined) {
                    this.flags[inSecond.flag][inFirst ? "set" : "clear"].push([choose, "yes"]);
                    result.push(inSecond);
                    continue;
                }
                this.flags.push({ set: [[choose, inFirst ? "yes" : "no"]], clear: [[choose, inFirst ? "no" : "yes"]] });
                result.push({ slot: owner.slot, type: owner.type, flag: this.flags.length - 1 });
            }
            scope.owners = result;
        });
    }

    protect(depth) {
        const { code } = this, limit = this.limit, handled = this.pick(3) > 0, last = !handled || this.pick(2) === 0;
        let body, handler, finalizer, ends = false, handlerEnds = false;
        this.limit = this.scopes.length;
        const inside = barrier => {
            let mark;
            const write = () => code.scope(own => {
                mark = own;
                this.exits[mark] ??= [];
                this.scopes.push({ mark, owners: [], barrier });
                this.finish(this.block(depth));
            });
            const steps = this.gather(write);
            if (!this.ended) this.open.add(code.last());
            return [run => run.scope(mark, steps)];
        };
        this.finalizers += last ? 1 : 0;
        const operation = code.protect(() => { body = inside(handled); ends = this.ended; },
            handled ? () => { handler = inside(false); handlerEnds = this.ended; } : undefined,
            last ? () => { finalizer = this.gather(() => { this.finalizers -= 1; const loops = this.loops; this.loops = []; this.finalizing = true; this.report(); if (this.pick(3) === 0) this.fail(); this.finalizing = false; this.loops = loops; }); } : undefined);
        this.limit = limit;
        this.step(run => run.protect(body, handler, finalizer));
        if (!ends && !handlerEnds) this.open.add(operation);
        return ends || handlerEnds;
    }

    loop(depth) {
        const { code, program: { int32, truth } } = this, limit = this.limit, rounds = code.local(int32), count = 1 + this.pick(2);
        code.compute(rounds, "Subtract", 0, 0);
        let mark, body, step;
        this.limit = this.scopes.length;
        code.loop(own => {
            mark = own;
            code.choose([code.compare(code.temporary(truth), "less", [rounds], count)], () => {}, () => { this.open.add(code.break(mark)); });
            this.loops.push([mark, this.scopes.length - 1]);
            body = this.gather(() => this.scope(depth));
            this.loops.pop();
        }, () => {
            code.write([rounds], code.compute(code.temporary(int32), "Add", [rounds], 1));
            this.fails(code.last() - 1);
            step = this.pick(3) === 0 ? this.gather(() => this.report()) : [];
        });
        this.limit = limit;
        this.step(run => run.loop(mark, count, body, step));
    }

    leave() {
        const { code } = this, loop = this.loops[this.pick(this.loops.length + 1)];
        if (loop === undefined) {
            const operation = this.form === "sequence" ? code.end() : code.leave(this.out, code.copy(code.temporary(this.program.int32), [this.sink]));
            this.left(operation, -1);
            this.step(() => { throw new Left("return"); });
            return;
        }
        const [mark, depth] = loop, again = this.pick(2) === 0;
        this.left(again ? code.continue(mark) : code.break(mark), depth);
        this.step(() => { throw new Left(again ? "continue" : "break", mark); });
    }
    left(operation, until) {
        this.open.add(operation);
        this.exit(operation, "left", until);
        const ended = this.scopes.slice(until + 1).flatMap(scope => scope.owners);
        this.released(operation, ended, until);
    }

    // Whether control reaches the end of the block.
    block(depth) {
        for (let count = 1 + this.pick(4); count > 0; count -= 1) {
            if (this.form !== "ordinary" && this.pick(3) === 0) this.wait();
            if (this.pick(5) === 0) this.acquire();
            const kind = this.pick(depth === 0 ? 6 : 11);
            if (kind < 1) this.report();
            else if (kind < 3) this.fail();
            else if (kind < 6) this.move();
            else if (kind < 7) { if (!this.scope(depth - 1)) return false; }
            else if (kind < 9) { if (!this.choose(depth - 1)) return false; }
            else if (kind < 10) { if (!this.protect(depth - 1)) return false; }
            else this.loop(depth - 1);
            if (this.pick(12) === 0) { this.leave(); return false; }
        }
        return true;
    }

    body() {
        const { code, types: { log, part, task }, program: { int32 } } = this;
        this.log = code.input(log, "change");
        this.switches = [0, 1, 2, 3].map(() => code.input(int32));
        this.out = this.form === "sequence" ? -1 : code.output(int32);
        this.sink = code.local(int32);
        const calls = this.program.callable([int32], task);
        this.make = code.input(calls);
        if (this.form === "task") this.gate = code.input(calls);
        const inputs = [part, part, task, part, task].map(type => ({ slot: code.input(type), type }));
        this.inputs = inputs.map(input => input.slot);
        this.loops = []; this.limit = 0; this.branch = 0; this.finalizers = 0;
        code.compute(this.sink, "Subtract", 0, 0);
        // The inputs belong to the root scope, or to one around the statements.
        const write = mark => {
            this.exits[mark] = [];
            this.scopes.push({ mark, owners: inputs, barrier: false });
            if (this.form === "sequence") { this.closed(code.start()); this.step(run => run.wait(0, 0)); }
            this.report();
            if (this.block(3)) this.leave();
            this.scopes.pop();
        };
        if (this.rooted) write(0);
        this.root = this.rooted ? 0 : code.scope(write);
        code.facts(this);
        return this;
    }

    // `last` is the number of the suspension where the body is closed, or -1.
    interpret(switches, broken, last = -1) {
        let suspensions = 0, closing = false;
        const suspends = this.form === "sequence" ? 0 : 1;
        const owners = new Map([[this.root, []]]), values = new Map(), trace = [];
        const run = {
            switches, trace,
            own(mark, slot, value) { values.set(slot, value); owners.get(mark).push(slot); },
            take(slot) {
                const value = values.get(slot);
                values.delete(slot);
                for (const list of owners.values()) if (list.includes(slot)) list.splice(list.indexOf(slot), 1);
                return value;
            },
            release(value) { trace.push(value); if (value >= 200 && broken) throw new Failure("closing " + value); },
            wait(number, fails) {
                assert.equal(closing, false, "waits while it is closed");
                if (suspends === 0) trace.push("y" + number);
                if ((suspensions += 1) === last) {
                    closing = true;
                    if (suspends === 1) trace.push("c" + number);
                    throw new Closed();
                }
                if (fails > 0) throw new Failure("waiting");
            },
            all(steps) { for (const step of steps) step(run); },
            // Every owner is released, also after an error. The last error wins.
            scope(mark, steps) {
                owners.set(mark, []);
                run.guarded(() => run.all(steps), () => run.end(mark));
            },
            guarded(action, after) { try { action(); } finally { after(); } },
            end(mark) {
                const slot = owners.get(mark).at(-1);
                if (slot === undefined) return;
                run.guarded(() => run.release(run.take(slot)), () => run.end(mark));
            },
            protect(body, handler, finalizer) {
                run.guarded(() => {
                    try { run.all(body); } catch (error) {
                        if (closing || handler === undefined || !(error instanceof Failure)) throw error;
                        run.all(handler);
                    }
                }, () => { if (finalizer) run.all(finalizer); });
            },
            loop(mark, count, body, step) {
                for (let round = 0; round < count; round += 1) {
                    try { run.all(body); } catch (left) {
                        if (!(left instanceof Left) || left.mark !== mark) throw left;
                        if (left.kind === "break") return;
                    }
                    run.all(step);
                }
            },
        };
        [100, 101, 200, 103, 204].forEach((value, position) => run.own(this.root, this.inputs[position], value));
        return outcome(trace, () => run.guarded(() => run.all(this.steps), () => run.end(this.root)), () => closing);
    }
}

function outcome(trace, action, closing = () => false) {
    let end = "end";
    try { action(); } catch (error) {
        if (!(error instanceof Left) && !(error instanceof Closed)) {
            // Anything else is a defect of the output, for example a release of something that is not there.
            if (!(error instanceof Failure) && !(error instanceof RangeError)) return trace.join(" ") + " " + error;
            end = error.message.startsWith("closing") ? error.message : "failure";
        }
    }
    return trace.join(" ") + " " + (end === "end" && closing() ? "closed" : end);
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
