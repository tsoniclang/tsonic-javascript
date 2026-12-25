import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { Program, target } from "../program/build.mjs";
import { random, run } from "../program/run.mjs";

test("a temporary is written where it is used, and a returned value in the return", async () => {
    const program = new Program(), { int32 } = program;
    const code = program.code(), a = code.input(int32), b = code.input(int32), out = code.output(int32);
    const sum = code.compute(code.temporary(int32), "Add", [a], [b]);
    code.leave(out, sum);
    code.done("add", out);
    const { text, api } = await run(program);
    assert.equal(api.add(2, 3), 5);
    assert.throws(() => api.add(2147483647, 1), error => error.constructor === Error && error.category === "Overflow");
    assert.doesNotMatch(text, /let /);
});

test("a branch with values is an expression, and one with checks is a statement", async () => {
    const program = new Program(), { int32, truth } = program;
    for (const checked of [false, true]) {
        const code = program.code(), a = code.input(int32), b = code.input(int32), out = code.output(int32);
        const less = code.compare(code.temporary(truth), "less", [a], [b]), chosen = code.temporary(int32);
        const side = value => () => code.write([chosen], checked ? code.compute(code.temporary(int32), "Add", [value], 1) : code.copy(code.temporary(int32), [value]));
        code.choose([less], side(a), side(b));
        code.leave(out, chosen);
        code.done(checked ? "after" : "least", out);
    }
    const { text, api } = await run(program);
    assert.deepEqual([api.least(1, 2), api.least(5, 2), api.after(1, 2), api.after(5, 2)], [1, 2, 2, 3]);
    assert.match(text, /return \$1 < \$2 \? \$1 : \$2;/);
});

test("a loop leaves by its head, and a step with a check follows the body", async () => {
    const program = new Program(), { int32, truth } = program;
    const code = program.code(), count = code.input(int32), out = code.output(int32), i = code.local(int32), sum = code.local(int32);
    code.copy(i, [count]);
    code.compute(i, "Subtract", [count], [count]);
    code.compute(sum, "Subtract", [count], [count]);
    code.loop(mark => {
        code.choose([code.compare(code.temporary(truth), "less", [i], [count])], () => {}, () => code.break(mark));
        code.choose([code.compare(code.temporary(truth), "equal", [i], 2)], () => code.continue(mark));
        code.write([sum], code.compute(code.temporary(int32), "Add", [sum], [i]));
    }, () => code.write([i], code.compute(code.temporary(int32), "Add", [i], 1)));
    code.leave(out, code.copy(code.temporary(int32), [sum]));
    code.done("sum", out);
    const { text, api } = await run(program);
    assert.equal(api.sum(5), 0 + 1 + 3 + 4);
    assert.match(text, /while \(\$\d+ < \$1\) \{/);
});

test("a write through a loan with a key changes the storage of the caller", async () => {
    const program = new Program(), { int32 } = program;
    const code = program.code(), it = code.input(int32, "change"), from = code.input(int32);
    code.write([it, target(int32)], from);
    program.entry("set", code.done("set"));
    const { api } = await run(program), pixel = { red: 1 };
    api.set(pixel, "red", 7);
    assert.equal(pixel.red, 7);
});

test("a copy is independent if the original can change", async () => {
    const program = new Program(), { int32 } = program;
    const pixel = program.record("Pixel", { red: int32 }), line = program.record("Line", { from: pixel, to: pixel });
    const code = program.code(), it = code.input(line, "read"), out = code.output(line);
    code.leave(out, code.copy(code.temporary(line), [it, target(line)]));
    program.entry("clone", code.done("clone", out));
    const { api } = await run(program), old = { from: { red: 1 }, to: { red: 2 } }, next = api.clone(old);
    assert.deepEqual(next, old);
    next.from.red = 9;
    assert.equal(old.from.red, 1);
});

test("the test of an arm fits the form of the union", async () => {
    const program = new Program(), { int32, truth, text, absence, float64 } = program;
    const pixel = program.record("Pixel", { red: int32 });
    const cases = [["number", int32, [int32, text, absence], [[3, true], ["a", false], [null, false]]],
        ["object", pixel, [pixel, text, absence], [[{ red: 1 }, true], [null, false], ["a", false]]],
        ["there", pixel, [pixel, absence], [[{ red: 1 }, true], [null, false]]],
        ["none", absence, [pixel, absence], [[{ red: 1 }, false], [null, true]]]];
    for (const [name, wanted, arms] of cases) {
        const union = program.union(...arms), code = program.code(), it = code.input(union, "read"), out = code.output(truth);
        code.leave(out, code.testArm(code.temporary(truth), [it, target(union)], wanted));
        code.done(name, out);
    }
    const { api } = await run(program);
    for (const [name, , , samples] of cases) for (const [value, wanted] of samples) assert.equal(api[name](value), wanted, name);
});

class Left { constructor(kind, mark, value) { this.kind = kind; this.mark = mark; this.value = value; } }

// Writes a body and at the same time an interpreter of it: a list of steps on an array of slots.
function randomBody(program, code, seed) {
    const source = random(seed), pick = count => source.next().value % count;
    const { int32, truth } = program, locals = [], out = code.output(int32), first = [code.input(int32), code.input(int32)];
    let list = [];
    const step = action => list.push(action);
    const operand = () => { const place = pick(4) === 0 ? pick(9) : [locals[pick(locals.length)]]; return place; };
    const value = (slots, place) => typeof place === "number" ? place : slots[place[0]];
    const gather = write => { const outside = list; list = []; write(); const inside = list; list = outside; return inside; };
    for (const input of first) {
        const local = code.local(int32);
        code.copy(local, [input]);
        step(slots => { slots[local] = slots[input]; });
        locals.push(local);
    }
    function computed(name, left, right) {
        const result = code.compute(code.temporary(int32), name, left, right);
        step(slots => {
            const [a, b] = [value(slots, left), value(slots, right)].map(BigInt);
            const exact = name === "Add" ? a + b : name === "Subtract" ? a - b : a * b;
            if (exact !== BigInt.asIntN(32, exact)) throw new RangeError(name);
            slots[result] = Number(exact);
        });
        return result;
    }
    function expression(depth) {
        if (depth === 0 || pick(4) === 0) {
            const from = [locals[pick(locals.length)]], result = code.copy(code.temporary(int32), from);
            step(slots => { slots[result] = slots[from[0]]; });
            return result;
        }
        if (pick(5) === 0) {
            const test = condition(), result = code.temporary(int32);
            const side = () => { const from = expression(depth - 1); code.write([result], from); step(slots => { slots[result] = slots[from]; }); };
            let yes, no;
            code.choose([test], () => { yes = gather(side); }, () => { no = gather(side); });
            step(slots => execute(slots[test] ? yes : no, slots));
            return result;
        }
        const left = expression(depth - 1), right = pick(2) ? [expression(depth - 1)] : operand();
        return computed(["Add", "Subtract", "Multiply"][pick(3)], [left], right);
    }
    function condition() {
        const left = operand(), right = operand(), name = pick(2) ? "less" : "equal", result = code.compare(code.temporary(truth), name, left, right);
        step(slots => { const [a, b] = [value(slots, left), value(slots, right)]; slots[result] = name === "less" ? a < b : a === b; });
        if (pick(3)) return result;
        const other = code.negate(code.temporary(truth), [result]);
        step(slots => { slots[other] = !slots[result]; });
        return other;
    }
    function store(local) {
        const from = expression(3);
        code.write([local], from);
        step(slots => { slots[local] = slots[from]; });
    }
    function statement(depth, loops) {
        const kind = pick(depth === 0 ? 3 : 7);
        if (kind < 2) return store(locals[pick(locals.length)]);
        if (kind === 2) {
            const local = code.local(int32);
            store(local);
            locals.push(local);
            return;
        }
        if (kind < 5) {
            const test = condition(), last = pick(4), mark = loops[pick(loops.length)];
            let yes, no;
            code.choose([test], () => { yes = gather(() => { block(depth - 1, loops); if (last < 2) leave(last, mark); }); },
                pick(2) ? () => { no = gather(() => block(depth - 1, loops)); } : () => { no = []; });
            step(slots => execute(slots[test] ? yes : no, slots));
            return;
        }
        repeat(depth, loops);
    }
    function leave(kind, mark) {
        if (kind === 0 || mark === undefined) {
            const from = expression(1);
            code.leave(out, from);
            step(slots => { throw new Left("return", null, slots[from]); });
        } else if (pick(2)) { code.break(mark); step(() => { throw new Left("break", mark); }); }
        else { code.continue(mark); step(() => { throw new Left("continue", mark); }); }
    }
    // Ends after a few rounds, because nothing else writes the counter.
    function repeat(depth, loops) {
        const rounds = code.local(int32), limit = pick(4), body = [], after = [];
        const zero = computed("Subtract", 1, 1);
        code.write([rounds], zero);
        step(slots => { slots[rounds] = slots[zero]; });
        let loop;
        code.loop(mark => {
            loop = mark;
            body.push(...gather(() => {
                const test = code.compare(code.temporary(truth), "less", [rounds], limit);
                step(slots => { slots[test] = slots[rounds] < limit; });
                code.choose([test], () => {}, () => code.break(mark));
                step(slots => { if (!slots[test]) throw new Left("break", mark); });
                block(depth - 1, [...loops, mark]);
            }));
        }, () => {
            after.push(...gather(() => {
                const next = computed("Add", [rounds], 1);
                code.write([rounds], next);
                step(slots => { slots[rounds] = slots[next]; });
                if (pick(3) === 0) store(locals[pick(locals.length)]);
            }));
        });
        step(slots => {
            for (;;) {
                try { execute(body, slots); } catch (left) {
                    if (!(left instanceof Left) || left.mark !== loop) throw left;
                    if (left.kind === "break") return;
                }
                execute(after, slots);
            }
        });
    }
    function block(depth, loops) {
        const known = locals.length;
        for (let count = 1 + pick(3); count > 0; count -= 1) statement(depth, loops);
        locals.length = known;
    }
    block(3, []);
    leave(0);
    const main = list;
    return { out, interpret(a, b) {
        const slots = [];
        slots[first[0]] = a; slots[first[1]] = b;
        try { execute(main, slots); } catch (left) { if (left instanceof Left) return left.value; throw left; }
    } };
}

function execute(steps, slots) { for (const action of steps) action(slots); }

function outcome(action) {
    try { return String(action()); } catch (error) {
        if (error instanceof RangeError) return "fault " + error.message;
        if (error.constructor === Error && error.category === "Overflow") return "fault " + error.operation;
        throw error;
    }
}

test("random bodies do what an interpreter of their operations does", async () => {
    const program = new Program(), bodies = [];
    for (let seed = 1; seed <= 400; seed += 1) {
        const code = program.code(), body = randomBody(program, code, seed);
        code.done("run" + seed, body.out);
        bodies.push([seed, body]);
    }
    const { api } = await run(program), results = new Map();
    for (const [seed, body] of bodies) for (const inputs of [[0, 0], [1, 2], [-3, 5], [70000, 70000], [2147483647, -2147483648]]) {
        const wanted = outcome(() => body.interpret(...inputs));
        assert.equal(outcome(() => api["run" + seed](...inputs)), wanted, "seed " + seed + " with " + inputs);
        const kind = wanted.startsWith("fault") ? "fault" : "value";
        results.set(kind, (results.get(kind) ?? 0) + 1);
    }
    // Both kinds have to occur, or the test proves nothing.
    assert.ok(results.get("fault") > 100 && results.get("value") > 100, JSON.stringify([...results]));
});

test("an ignored map lookup still evaluates the key and a whole slice keeps the original range", async () => {
    const program = new Program(), { int32 } = program;
    const table = program.map(int32, int32), lookup = program.code(), items = lookup.input(table, "read");
    const key = program.external("key", "./key.mjs", [], int32);
    const next = lookup.callExternal(key, [], lookup.temporary(int32));
    lookup.builtIn("get", table, [items, next]);
    lookup.end();
    program.entry("probe", lookup.done("probe"));
    const part = program.slice(int32), whole = program.code(), input = whole.input(part, "read");
    const result = whole.builtIn("part", part, [input], whole.temporary(part, "read")), out = whole.output(part, "read");
    whole.leave(out, result);
    program.entry("whole", whole.done("whole", out, part, "read"));
    const { api, path } = await run(program, { "key.mjs": "export let calls = 0; export function key() { return ++calls; }" });
    const values = new Map([[1, 7]]);
    api.probe(values);
    api.probe(values);
    assert.equal((await import(new URL("key.mjs", pathToFileURL(path)))).calls, 2);
    assert.deepEqual([...values], [[1, 7]]);
    const view = { data: [1, 2, 3, 4], start: 1, count: 2 };
    assert.equal(api.whole(view), view);
});
