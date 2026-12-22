export const sum = `function twice(n: int32): int32 { return n + n; }

export function run(): int32 {
    let total = 0;
    for (let i = 0; i < 10; i += 1) {
        if (i === 3) continue;
        if (i === 8) break;
        total += twice(i);
    }
    return total;
}`;

export const fibonacci = `function fib(n: int32): int32 {
    if (n < 2) return n;
    return fib(n - 1) + fib(n - 2);
}

export function run(n: int32): int32 { return fib(n); }`;

export const conditional = `export function run(x: boolean): string {
    return x && (1 / 0 === 0) ? "bad" : "ok";
}`;

export const loop = `export function run(n: int32): int32 {
    let x = 0;
    while (x < n) x += 1;
    return x;
}`;

export const apply = `import { twice as f } from "./math.js";

export function run(x: int32): int32 {
    return f(1) + f(x) + f(x + 1);
}`;

export const math = `export function twice(n: int32): int32 { return n + n; }
export function unused(n: int32): int32 { return 1 / n; }`;

export const main = `export function main(): void {
    let x = 1;
    x += 1;
    if (x !== 2) { const fault = 1 / 0; }
}`;

export const counter = `class Counter {
    value: int32;
    constructor(start: int32) { this.value = start; }
    static initial(): int32 { return 2; }
    add(this: mut<Counter>, n: int32): void { this.value += n; }
    read(): int32 { return this.value; }
}

export function run(n: int32): int32 {
    let counter = new Counter(Counter.initial());
    counter.add(n);
    return counter.read();
}`;

export const nested = `class Count {
    n: int32;
    constructor(n: int32) { this.n = n; }
}

class Box {
    count: Count;
    constructor(n: int32) { this.count = new Count(n); }
}

function take(box: owned<Box>): int32 { return box.count.n; }

export function run(n: int32): int32 {
    let box = new Box(n);
    box.count.n = box.count.n + 1;
    return take(move(box));
}`;

export const release = `class Log {
    value: int32;
    constructor() { this.value = 0; }
}
class Stamp {
    log: mut<Log>;
    constructor(log: mut<Log>) { this.log = log; }
    @drop record(this: mut<Stamp>): void { this.log.value += 1; }
}
class Envelope {
    stamp: Stamp;
    constructor(log: mut<Log>) { this.stamp = new Stamp(log); }
}
function work(log: mut<Log>, early: boolean): void {
    const first = new Envelope(log);
    if (early) return;
}
export function run(early: boolean): int32 {
    let log = new Log();
    work(log, early);
    return log.value;
}`;

export const finish = `class Receipt {
    amount: int32;
    constructor(amount: int32) { this.amount = amount; }
    @finish settle(this: owned<Receipt>): void { this.amount = 0; }
}
export function run(): int32 {
    let receipt = new Receipt(42);
    const amount = receipt.amount;
    move(receipt).settle();
    return amount;
}`;

export const returned = `class Counter {
    value: int32;
    constructor(start: int32) { this.value = start; }
    current(this: mut<Counter>): mut<int32> { return this.value; }
}
export function run(start: int32): int32 {
    let counter = new Counter(start);
    let place: mut<int32> = counter.current();
    place += 2;
    return counter.value;
}`;

export const choosePlace = `class Levels {
    left: int32;
    right: int32;
    constructor() { this.left = 3; this.right = 8; }
}
function choose(levels: mut<Levels>, left: boolean): mut<int32> {
    return left ? levels.left : levels.right;
}
export function run(left: boolean): int32 {
    let levels = new Levels();
    let channel: mut<int32> = choose(levels, left);
    channel += 2;
    return levels.left * 100 + levels.right;
}`;

export const projected = `class Pair {
    a: int32;
    b: int32;
    constructor(n: int32) { this.a = n; this.b = 0; }
}
function record(value: int32, target: mut<int32>): void { target = value; }
export function run(first: boolean): int32 {
    let x = new Pair(4);
    let y = new Pair(7);
    record((first ? x : y).a, x.b);
    return x.b;
}`;

export const inspect = `class Log {
    value: int32;
    constructor() { this.value = 0; }
}
class Stamp {
    log: mut<Log>;
    constructor(log: mut<Log>) { this.log = log; }
    @drop record(this: mut<Stamp>): void { this.log.value += 1; }
}
function test(value: Stamp, flag: boolean): boolean { return flag; }
export function run(flag: boolean): int32 {
    let log = new Log();
    if (test(new Stamp(log), flag)) return log.value;
    {
        let stamp = new Stamp(log);
        stamp;
        flag ? stamp : stamp;
    }
    return 10 + log.value;
}`;
