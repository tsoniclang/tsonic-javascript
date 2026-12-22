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
