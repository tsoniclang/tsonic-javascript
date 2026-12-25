import { test } from "node:test";
import { traced } from "../../support/trace.mjs";

const tokens = `
    class Token {
        id: int32;
        constructor(n: int32) { this.id = n; }
        @drop dispose(this: mut<Token>): void { note(this.id); }
    }
    export function make(n: int32): Token { return new Token(n); }
    export function end(owner: owned<Token>): void {}
`;

test("a generator consumes its input before entry and releases it on every close path", () => {
    traced(tokens + `
        export function* stream(t: owned<Token>, n: owned<int32>): Sequence<int32 | null> {
            note(1);
            const inner = new Token(2);
            try {
                yield t.id;
                yield null;
                yield 42 / n;
            } finally { note(3); }
        }
    `, ["make","stream"], `
        const unopened = api.stream(api.make(5), 1);
        events();
        assert.deepEqual(unopened.return(), {done:true, value:undefined});
        unopened.return();
        events(5);
        const short = api.stream(api.make(6), 1);
        assert.deepEqual(short.next(), {done:false, value:6});
        events(1);
        short.return(); short.return(); events(3,2,6);
        for (const n of [1,0]) {
            const iterator = api.stream(api.make(7), n);
            events();
            assert.deepEqual(iterator.next(), {done:false,value:7});
            events(1);
            assert.deepEqual(iterator.next(), {done:false,value:null});
            if (n === 0) assert.throws(() => iterator.next(), {category:"ZeroDivisor", operation:"Divide"});
            else assert.deepEqual(iterator.next(), {done:false,value:42});
            assert.deepEqual(iterator.next(), {done:true,value:undefined});
            iterator.return(); events(3,2,7);
        }
    `);
});

test("a suspended parent closes the child before its own finalizer and cleanup", () => {
    traced(tokens + `
        async function child(t: owned<Token>): Task<Token> {
            note(1);
            return move(t);
        }
        export async function outer(v: owned<Token>): Task<int32> {
            const local = new Token(3);
            try {
                const result = await child(move(v));
                note(4);
                return result.id;
            } finally { note(2); }
        }
        export async function take(v: owned<Token>): Task<Token> { return move(v); }
    `, ["make","outer","take","end"], `
        const pending = api.outer(api.make(7));
        events(1);
        pending.take(() => assert.fail("cancelled task delivered"));
        pending.close(); pending.close();
        events(7,2,3);
        await Promise.resolve();
        events();
        const live = api.outer(api.make(8));
        events(1);
        const completed = await new Promise(receive => live.take(receive));
        assert.deepEqual(completed,{ok:true,value:8});
        events(4,8,2,3);
        live.close();
        assert.throws(() => live.take(() => {}), /TaskConsumed/);
        const abandoned = api.take(api.make(9));
        abandoned.take(() => assert.fail("close lost the delivery gap"));
        abandoned.close(); events(9);
        await Promise.resolve();
        const owned = api.take(api.make(10));
        const result = await new Promise(receive => owned.take(receive));
        owned.close(); events();
        assert.ok(result.ok);
        api.end(result.value); events(10);
    `);
});

test("synchronous borrowed prefix, movable state and task failures survive nested await", () => {
    traced(tokens + `
        async function compute(n: owned<int32>): Task<int32> { return 42 / n; }
        export async function read(t: Token, n: owned<int32>): Task<int32> {
            const id = t.id;
            const held = new Token(2);
            const part = await compute(n);
            return id + part + held.id;
        }
    `, ["make","read","end"], `
        for (const n of [1,0]) {
            const input = api.make(3);
            const task = api.read(input,n);
            api.end(input); events(3);
            const outcome = await new Promise(resolve => task.take(resolve));
            assert.equal(outcome.ok,n===1);
            if (outcome.ok) assert.equal(outcome.value,47);
            else {
                assert.equal(outcome.value.category,"ZeroDivisor");
                assert.equal(outcome.value.operation,"Divide");
                assert.equal(outcome.value.source,"main.ts");
            }
            task.close(); events(2);
        }
    `);
});

test("a closed guard can precede a yield and the next advance can reacquire", () => {
    traced(tokens + `
        export function* sequence():Sequence<int32> {
            const m = new Mutex<int32>(41);
            { using g = m.lock(); g.value += 1; }
            yield 1;
            let n: int32;
            { using g = m.lock(); n = g.value; }
            yield n;
        }
    `, ["sequence"], `
        assert.deepEqual(Array.from(api.sequence()), [1,42]);
    `, {worker:true});
});

test("a moved closure carries transferable state in a task frame until delivery or cancellation", () => {
    traced(tokens + `
        function read(t:Token):int32 { return t.id; }
        async function step():Task<int32> { return 2; }
        export async function run(t:owned<Token>):Task<int32> {
            const cb = move(():int32 => read(t));
            const n = await step();
            return cb()+n;
        }
    `,["make","run"],`
        const first=api.run(api.make(40));
        events();
        const result=await new Promise(receive=>first.take(receive));
        assert.deepEqual(result,{ok:true,value:42});
        events(40);
        const cancelled=api.run(api.make(9));
        cancelled.close(); cancelled.close();
        await Promise.resolve();
        events(9);
    `);
});

test("generator close unwinds only entered scopes, in order, at every yield", () => {
    traced(tokens + `
        export function* rows(n: owned<int32>): Sequence<int32> {
            const outer = new Token(90);
            try {
                for (let i: int32 = 0; i < n; i += 1) {
                    const inner = new Token(20 + i);
                    try {
                        note(i);
                        yield i * i;
                    } finally { note(10 + i); }
                }
            } finally { note(80); }
        }
    `, ["rows"], `
        for (let n = 0; n <= 8; n++) {
            for (let stop = 0; stop <= n; stop++) {
                const rows = api.rows(n);
                events();
                for (let i = 0; i < stop; i++) {
                    assert.deepEqual(rows.next(), {done: false, value: i * i});
                    if (i === 0) events(0);
                    else events(9 + i, 19 + i, i);
                }
                if (stop === n) assert.equal(rows.next().done, true);
                rows.return();
                rows.return();
                assert.equal(rows.next().done, true);
                if (stop > 0) events(9 + stop, 19 + stop, 80, 90);
                else if (n === 0) events(80, 90);
                else events();
            }
        }
    `);
});

test("an awaited failure unwinds the current iteration and every enclosing scope once", () => {
    traced(tokens + `
        async function quotient(divisor: owned<int32>): Task<int32> { return 12 / divisor; }
        export async function sum(n: owned<int32>, fail: owned<int32>): Task<int32> {
            const outer = new Token(90);
            let total: int32 = 0;
            try {
                for (let i: int32 = 0; i < n; i += 1) {
                    const inner = new Token(20 + i);
                    try {
                        note(i);
                        const value = await quotient(i === fail ? 0 : 2);
                        total += value;
                    } finally { note(10 + i); }
                }
                return total;
            } finally { note(80); }
        }
    `, ["sum"], `
        for (let n = 0; n <= 8; n++) {
            for (let fail = 0; fail <= n; fail++) {
                const task = api.sum(n, fail);
                const result = await new Promise(receive => task.take(receive));
                assert.equal(result.ok, fail === n);
                if (result.ok) assert.equal(result.value, 6 * n);
                else {
                    assert.equal(result.value.category, "ZeroDivisor");
                    assert.equal(result.value.operation, "Divide");
                }
                task.close();
                task.close();
                const entered = Math.min(n, fail + 1);
                const trace = Array.from({ length: entered }, (_, i) => [i, i + 10, i + 20]);
                events(...trace.flat(), 80, 90);
            }
        }
    `);
});

test("waiting for a sequence item preserves the finalizer and handler even without reading the item", () => {
    traced(`
        async function* stream(): AsyncSequence<int32> { yield 5; yield 6; }
        export async function count(): Task<int32> {
            let n: int32 = 0;
            try {
                try {
                    for await (const item of stream()) { n += 1; }
                } finally { note(n); throw new Error("after"); }
            } catch (error) { note(8); }
            return n;
        }
    `, ["count"], `
        const result = await new Promise(receive => api.count().take(receive));
        assert.deepEqual(result, { ok: true, value: 2 });
        events(2, 8);
    `);
});
