import { test } from "node:test";
import { traced } from "./support/trace.mjs";

// What a body does at each point where it waits, and in which order its owners end. The rules are in part 9 of the
// low-level design of the compiler.
const common = `
    import { Error, Sequence, Shared, Task, Weak } from "tsonic/resources";
    class Token {
        id: int32;
        constructor(n: int32) { this.id = n; }
        @drop dispose(this: mut<Token>): void { note(this.id); }
    }
    async function step(n: owned<int32>): Task<int32> { return n; }
`;
const helpers = `
    const received = task => new Promise(receive => task.take(receive));
    async function run(name, value, ended, closed) {
        assert.deepEqual(await received(api[name]()), { ok: true, value });
        events(...ended);
        const task = api[name]();
        task.close();
        await Promise.resolve();
        events(...closed);
    }
    // Requests so many values and closes the sequence.
    function advance(sequence, values, ...ended) {
        for (const value of values) assert.deepEqual(sequence.next(), { done: false, value });
        assert.deepEqual(sequence.return(), { done: true, value: undefined });
        assert.equal(sequence.next().done, true);
        events(...ended);
    }
`;

test("a temporary and a known function live across a suspension", () => {
    traced(common + `
        function use(token: Token, n: int32): int32 { return token.id * n; }
        function apply(f: (n: int32) => int32, n: int32): int32 { return f(n); }
        export async function temporary(): Task<int32> { return use(new Token(1), await step(4)); }
        export async function known(): Task<int32> { return apply((n: int32): int32 => n + 1, await step(4)); }
    `, ["temporary", "known"], helpers + `
        await run("temporary", 4, [1], [1]);
        await run("known", 5, [], []);
    `);
});

test("nothing after a task without a value runs, and the handler gets its error", () => {
    traced(common + `
        async function broken(): Task<never> { throw new Error("broken"); }
        export async function never(): Task<int32> {
            const token = new Token(1);
            try { return await broken(); } catch (error) { note(9); } finally { note(8); }
            return 5;
        }
        export async function direct(): Task<int32> { return await broken(); }
    `, ["never", "direct"], helpers + `
        await run("never", 5, [9, 8, 1], [8, 1]);
        const { ok, value } = await received(api.direct());
        assert.deepEqual([ok, value.message], [false, "broken"]);
    `);
});

test("a weak handle gives an owner while there is one", () => {
    traced(common + `
        export async function shared(): Task<int32> {
            const owner = new Shared<Token>(new Token(3));
            const weak = owner.weak();
            const first = await step(1);
            const again = weak.upgrade();
            if (again === null) return 0;
            return first + again.value.id;
        }
        export function gone(): boolean {
            let weak: Weak<Token> | null = null;
            { const owner = new Shared<Token>(new Token(3)); weak = owner.weak(); }
            return weak === null ? false : weak.upgrade() === null;
        }
    `, ["shared", "gone"], helpers + `
        await run("shared", 4, [3], [3]);
        assert.equal(api.gone(), true);
        events(3);
    `);
});

test("a sequence closes the regions around each of its suspensions", () => {
    traced(common + `
        export function* leaves(): Sequence<int32> {
            let n: int32 = 0;
            while (n < 3) {
                n += 1;
                const token = new Token(n);
                try { yield n; } finally { note(10 + n); if (n === 2) { break; } }
            }
            note(99);
        }
        export function* nested(): Sequence<int32> {
            const outer = new Token(1);
            try {
                yield 1;
                const inner = new Token(2);
                try { yield 2; } finally { note(12); }
                yield 3;
            } finally { note(11); }
        }
    `, ["leaves", "nested"], helpers + `
        advance(api.leaves(), []);
        advance(api.leaves(), [1], 11, 1);
        // The finalizer leaves the loop, so the body goes on after it.
        advance(api.leaves(), [1, 2], 11, 1, 12, 2, 99);
        advance(api.nested(), []);
        advance(api.nested(), [1], 11, 1);
        advance(api.nested(), [1, 2], 12, 2, 11, 1);
        advance(api.nested(), [1, 2, 3], 12, 2, 11, 1);
    `);
});

test("a release that fails while the body is closed passes its handlers", () => {
    traced(common + `
        function fail(n: int32): int32 { return 1 / n; }
        async function child(n: owned<int32>): Task<int32> {
            try { return await step(1); } finally { note(2); fail(n); }
        }
        export async function parent(n: owned<int32>): Task<int32> {
            const token = new Token(1);
            try { const pending = child(n); const first = await step(5); return first + await move(pending); } catch (error) { note(3); }
            note(4);
            return 7;
        }
    `, ["parent"], helpers + `
        const whole = api.parent(1);
        whole.close();
        events(2, 1);
        const broken = api.parent(0);
        assert.throws(() => broken.close(), { category: "ZeroDivisor" });
        events(2, 1);
        assert.deepEqual(await received(api.parent(1)), { ok: true, value: 6 });
        events(2, 1);
        assert.deepEqual(await received(api.parent(0)), { ok: true, value: 7 });
        events(2, 3, 4, 1);
    `);
});
