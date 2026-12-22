import test from "node:test";
import { traced } from "./support/trace.mjs";

const resource = `
    class Token {
        id: int32;
        constructor(id: int32) { this.id = id; }
        @drop release(this: mut<Token>): void { note(this.id); }
    }
    function fail(d: int32): int32 { return 1 / d; }
`;
const division = 'const error = {category:"ZeroDivisor", operation:"Divide"};';

test("fallthrough, return and loop exits each release their own live prefix", () => {
    traced(resource + `
        export function scopes(stop: boolean): void {
            const outer = new Token(1);
            {
                const inner = new Token(2);
                if (stop) return;
            }
            note(3);
        }
        export function loop(): void {
            const outer = new Token(0);
            for (let i: int32 = 1; i < 5; i += 1) {
                const local = new Token(i);
                if (i === 1) continue;
                if (i === 3) break;
                note(4);
            }
            note(5);
        }
        export function overwrite(transfer: boolean): void {
            let first = new Token(1);
            first = new Token(2);
            if (transfer) take(move(first));
            note(3);
        }
        function take(token: owned<Token>): void { note(4); }
    `, ["scopes", "loop", "overwrite"], `
        api.scopes(false); events(2, 3, 1);
        api.scopes(true); events(2, 1);
        api.loop(); events(1, 4, 2, 3, 5, 0);
        api.overwrite(false); events(1, 3, 2);
        api.overwrite(true); events(1, 4, 2, 3);
    `);
});

test("unwind retains the original numeric fault through nested handlers and finalizers", () => {
    traced(resource + `
        export function unwind(n: int32): int32 {
            const outer = new Token(1);
            try {
                const middle = new Token(2);
                try {
                    const inner = new Token(3);
                    return checked(n + 1);
                } finally { note(4); }
            } catch (fault) {
                note(5);
                throw move(fault);
            } finally { note(6); }
        }
    `, ["unwind"], `
        assert.equal(api.unwind(4), 5); events(3, 4, 2, 6, 1);
        assert.throws(() => api.unwind(2147483647), {category:"Overflow", operation:"Add"});
        events(3, 4, 2, 5, 6, 1);
    `);
});

test("finally can replace a pending owned return or abandon it on a new fault", () => {
    traced(resource + `
        function choose(mode: int32): Token {
            try {
                return new Token(1);
            } finally {
                note(3);
                if (mode === 1) return new Token(2);
                if (mode === 2) fail(0);
            }
        }
        export function run(mode: int32): int32 {
            const selected = choose(mode);
            note(4);
            return selected.id;
        }
    `, ["run"], `
        ${division}
        assert.equal(api.run(0), 1); events(3, 4, 1);
        assert.equal(api.run(1), 2); events(3, 1, 4, 2);
        assert.throws(() => api.run(2), error); events(3, 1);
    `);
});

test("operand failure before handoff and callee failure after handoff each clean once in reverse order", () => {
    traced(resource + `
        function make(id: int32, d: int32): Token {
            fail(d);
            note(id + 10);
            return new Token(id);
        }
        function consume(a: owned<Token>, b: owned<Token>, c: int32, d: int32): void {
            note(9);
            fail(d);
        }
        export function run(cut: int32): void {
            consume(make(1, cut), make(2, cut - 1), fail(cut - 2), cut - 3);
        }
    `, ["run"], `
        ${division}
        assert.throws(() => api.run(0), error); events();
        assert.throws(() => api.run(1), error); events(11, 1);
        assert.throws(() => api.run(2), error); events(11, 12, 2, 1);
        assert.throws(() => api.run(3), error); events(11, 12, 9, 2, 1);
        api.run(4); events(11, 12, 9, 2, 1);
    `);
});

test("receiver ownership crosses the same boundary as arguments", () => {
    traced(resource + `
        class Receiver {
            @drop release(this: mut<Receiver>): void { note(1); }
            accept(this: owned<Receiver>, arg: owned<Token>, n: int32, d: int32): void { note(3); fail(d); }
        }
        function receiver(d: int32): Receiver { fail(d); return new Receiver(); }
        export function run(cut: int32): void {
            receiver(cut).accept(new Token(2), fail(cut - 1), cut - 2);
        }
    `, ["run"], `
        ${division}
        assert.throws(() => api.run(0), error); events();
        assert.throws(() => api.run(1), error); events(2, 1);
        assert.throws(() => api.run(2), error); events(3, 2, 1);
        api.run(3); events(3, 2, 1);
    `);
});

test("construction tracks installation order until the whole object exists", () => {
    traced(resource + `
        function build(id: int32, d: int32): Token { fail(d); return new Token(id); }
        class Packet {
            a: Token;
            b: Token;
            constructor(cut: int32) {
                this.b = build(2, cut);
                this.a = build(1, cut - 1);
                fail(cut - 2);
            }
            @drop release(this: mut<Packet>): void { note(3); }
        }
        export function run(cut: int32): void { const packet = new Packet(cut); note(4); }
    `, ["run"], `
        ${division}
        assert.throws(() => api.run(0), error); events();
        assert.throws(() => api.run(1), error); events(2);
        assert.throws(() => api.run(2), error); events(3, 2, 1);
        api.run(3); events(4, 3, 2, 1);
    `);
});

test("a partially moved field can be restored without firing the whole hook prematurely", () => {
    traced(resource + `
        class Packet {
            a: Token;
            b: Token;
            constructor() { this.a = new Token(1); this.b = new Token(2); }
            @drop release(this: mut<Packet>): void { note(4); }
        }
        function replace(packet: owned<Packet>): Packet {
            const previous = move(packet.a);
            note(packet.b.id + 10);
            packet.a = new Token(3);
            return move(packet);
        }
        export function run(): void { const fresh = replace(new Packet()); note(fresh.a.id + 10); }
    `, ["run"], `
        api.run(); events(12, 1, 13, 4, 2, 3);
    `);
});

test("generic forwarding preserves a mandatory transaction and consumes it even on failed commit", () => {
    traced(resource + `
        class Transaction {
            id: int32;
            constructor(id: int32) { this.id = id; }
            @finish commit(this: owned<Transaction>): void { note(1); fail(this.id); }
            @finish rollback(this: owned<Transaction>): void { note(2); }
        }
        function relay<T>(value: owned<T>): T { return move(value); }
        function save(tx: owned<Transaction>, accept: boolean): void {
            if (accept) move(tx).commit();
            else move(tx).rollback();
        }
        export function run(id: int32, accept: boolean): void {
            save(relay(new Transaction(id)), accept);
            note(3);
        }
    `, ["run"], `
        ${division}
        api.run(1, true); events(1, 3);
        api.run(0, false); events(2, 3);
        assert.throws(() => api.run(0, true), error); events(1);
    `);
});

test("a drop hook can update its own field and release a different owner", () => {
    traced(resource + `
        function update(x:mut<int32>):void { x += 1; }
        class Numbered {
            id:int32;
            constructor() { this.id=40; }
            @drop close(this:mut<Numbered>):void {
                update(this.id);
                const other = new Token(42);
                note(this.id);
            }
        }
        export function finish():void { const n=new Numbered(); }
    `, ["finish"], `api.finish(); events(41,42);`);
});
