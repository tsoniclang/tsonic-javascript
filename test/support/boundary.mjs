// Each test loads its own copy. drain and callKept also separate calls in one test.
let total = 0;
let saved;

export function reset(base, key) { base[key].id += 1; }
export function record(n) { total += n; }
export function drain() {
    const n = total;
    total = 0;
    return n;
}
export function failClose() {
    record(1);
    throw new Error("close");
}

export function magnitude(n) { return Math.abs(n); }
export function truth(flag) { return flag; }
export function apply(f) { return f(); }

export function keep(f) {
    const previous = saved;
    saved = f;
    previous?.release?.();
}

export function callKept() {
    const f = saved;
    saved = undefined;
    try { return f(); }
    finally { f.release?.(); }
}

export class B {
    constructor(n) { this.n = n; }
    value() { return this.n; }
}
