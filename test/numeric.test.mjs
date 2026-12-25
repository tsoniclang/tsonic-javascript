import assert from "node:assert/strict";
import test from "node:test";
import { compile, exercise } from "./support/project.mjs";

// Compiles the definitions together with constants that use them. A function returns each constant, and a script compares
// them with the bits that the test supplies, independent of both paths. `vectors` has rows of a type, an expression and
// the expected bits.
function library(definitions, names, vectors) {
    const constants = vectors.map(([type, expression], i) =>
        `const result${i}: ${type} = ${expression};\nexport function constant${i}(): ${type} { return result${i}; }`);
    const output = compile({ "main.ts": constants.join("\n") + "\n" + definitions },
        { names: [...names, ...vectors.map((_, i) => "constant" + i)] });
    exercise(output, vectors.map(([type, expression, bits], i) => {
        const value = type === "float32" ? `BigInt(new Uint32Array(new Float32Array([api.constant${i}()]).buffer)[0])`
            : `BigInt.asUintN(${type.replace(/\D+/, "")}, BigInt(api.constant${i}()))`;
        return `assert.equal(${value}, ${bits}n, ${JSON.stringify(expression)});`;
    }).join("\n"));
    return output;
}

for (const width of [8, 16, 32, 64]) {
    for (const signed of [true, false]) {
        const type = (signed ? "int" : "uint") + width;
        const limit = 1n << BigInt(width - (signed ? 1 : 0));
        const min = signed ? -limit : 0n;
        const max = limit - 1n;
        const word = n => BigInt.asUintN(width, n);
        const value = n => n.toString() + (width === 64 ? "n" : "");

        test(type + " constants and live operations agree with exact integer bounds", () => {
            const limits = [min, min + 1n, max - 1n, max];
            if (width === 64) limits.push(9007199254740993n);
            const source = `
                export function add(a: ${type}, b: ${type}): ${type} { return a + b; }
                export function safe(a: ${type}, b: ${type}): ${type} { return checked(a + b); }
                export function square(a: ${type}): ${type} { return a * a; }
                export function divide(a: ${type}, b: ${type}): ${type} { return a / b; }
                export function strict(a: ${type}, b: ${type}): ${type} { return checked(a / b); }
                export function rem(a: ${type}, b: ${type}): ${type} { return checked(a % b); }
                export function left(a: ${type}, k: uint32): ${type} { return a << k; }
                export function right(a: ${type}, k: uint32): ${type} { return a >> k; }
                ${limits.map((n, i) => `export function edge${i}(): ${type} { return ${n}; }`).join("\n")}
            `;
            const vectors = [
                ...limits.map((n, i) => [type, `edge${i}()`, word(n)]),
                [type, `add(${max}, 1)`, word(min)],
                [type, `square(${max})`, 1n],
                [type, `left(1, ${width - 1})`, 1n << BigInt(width - 1)],
            ];
            if (signed) vectors.push(
                [type, `divide(${min}, -1)`, word(min)],
                [type, `rem(${min}, -1)`, 0n],
                [type, "rem(-7, 3)", word(-1n)],
            );
            const names = ["add", "safe", "square", "divide", "strict", "rem", "left", "right",
                ...limits.map((_, i) => "edge" + i)];
            const output = library(source, names, vectors);
            exercise(output, `
                const low = ${value(min)}, high = ${value(max)}, one = ${value(1n)}, zero = ${value(0n)};
                const edges = [${limits.map(value)}];
                for (const [i, expected] of edges.entries()) assert.equal(api["edge" + i](), expected);
                assert.equal(api.add(high, one), low);
                assert.equal(api.safe(high - one, one), high);
                assert.equal(api.square(high), one);
                assert.equal(api.left(one, ${width - 1}), ${value(signed ? min : limit / 2n)});
                assert.equal(api.right(high, 1), ${value(max / 2n)});
                assert.throws(() => api.safe(high, one), {category:"Overflow", operation:"Add"});
                assert.throws(() => api.divide(one, zero), {category:"ZeroDivisor", operation:"Divide"});
                assert.throws(() => api.rem(one, zero), {category:"ZeroDivisor", operation:"Remainder"});
                assert.throws(() => api.left(one, ${width}), {category:"ShiftRange", operation:"ShiftLeft"});
                if (${signed}) {
                    assert.equal(api.divide(low, -one), low);
                    assert.throws(() => api.strict(low, -one), {category:"Overflow", operation:"Divide"});
                    assert.equal(api.rem(low, -one), zero);
                    assert.equal(api.rem(${value(-7n)}, ${value(3n)}), -one);
                    assert.equal(api.right(-one, 1), -one);
                }
            `);
        });
    }
}

// Exponents around each place where the calculation changes: none, one, the width, 64 and the largest.
for (const width of [8, 16, 32, 64]) {
    for (const signed of [true, false]) {
        const type = (signed ? "int" : "uint") + width;
        test("powers and >>> of " + type + " agree with exact integers", () => {
            const output = compile({ "main.ts": `
                export function power(a: ${type}, e: uint32): ${type} { return a ** e; }
                export function exact(a: ${type}, e: uint32): ${type} { return checked(a ** e); }
                export function fill(a: ${type}, k: uint32): ${type} { return a >>> k; }
                export function assign(a: ${type}, e: uint32): ${type} { let b = a; b **= e; b >>>= 1; return b; }
            ` }, { names: ["power", "exact", "fill", "assign"] });
            exercise(output, `
                const bits = ${width}, wrap = n => ${signed ? "BigInt.asIntN" : "BigInt.asUintN"}(bits, n);
                const plain = n => ${width === 64 ? "n" : "Number(n)"};
                const low = ${signed ? "-(1n << BigInt(bits - 1))" : "0n"}, high = ${signed ? "-low - 1n" : "(1n << BigInt(bits)) - 1n"};
                const bases = [low, low + 1n, wrap(-3n), wrap(-2n), wrap(-1n), 0n, 1n, 2n, 3n, 5n, 7n, 10n, 15n, high / 2n, high - 1n, high];
                const modular = (a, e) => {
                    let result = 1n;
                    for (let i = 0; i < e; i += 1) result = wrap(result * a);
                    return result;
                };
                for (const a of bases) {
                    for (const e of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 15, 16, 21, 31, 32, 33, 62, 63, 64, 65, 66, 127]) {
                        const label = a + " ** " + e;
                        const wrapped = modular(a, e), exact = a ** BigInt(e);
                        assert.equal(api.power(plain(a), e), plain(wrapped), label);
                        assert.equal(api.assign(plain(a), e), plain(wrap(BigInt.asUintN(bits, wrapped) >> 1n)), label);
                        if (exact === wrapped) assert.ok(Object.is(api.exact(plain(a), e), plain(exact)), label);
                        else assert.throws(() => api.exact(plain(a), e), { category: "Overflow", operation: "Power" }, label);
                    }
                    for (let k = 0; k < bits; k += 1) {
                        assert.equal(api.fill(plain(a), k), plain(wrap(BigInt.asUintN(bits, a) >> BigInt(k))), a + " >>> " + k);
                    }
                    assert.throws(() => api.fill(plain(a), bits), { category: "ShiftRange" });
                }
                const last = 4294967295;
                for (const [a, e, value] of [[0n, last, 0n], [1n, last, 1n]${signed ? ", [-1n, last, -1n], [-1n, last - 1, 1n]" : ""}]) {
                    assert.equal(api.power(plain(a), e), plain(value));
                    assert.equal(api.exact(plain(a), e), plain(value));
                }
                assert.equal(api.power(plain(2n), last), plain(0n));
                assert.throws(() => api.exact(plain(2n), last), { category: "Overflow", operation: "Power" });
            `);
        });
    }
}

test("the power of a float is that of JavaScript, rounded for float32", () => {
    const output = compile({ "main.ts": `
        export function double(a: float64, b: float64): float64 { return a ** b; }
        export function single(a: float32, b: float32): float32 { return a ** b; }
        export function sign(a: float64): float64 { return (-a) ** 2 + -(a ** 2) * (2 ** a) ** 2; }
    ` }, { names: ["double", "single", "sign"] });
    exercise(output, `
        for (const a of [0, 0.5, 1, 2, 3, 10, -2, Infinity]) for (const b of [0, 0.5, -1, 2, 3, 31.5]) {
            assert.ok(Object.is(api.double(a, b), a ** b));
            assert.ok(Object.is(api.single(a, b), Math.fround(a ** b)));
        }
        assert.equal(api.sign(3), 9 - 9 * 64);
    `);
});

test("checked narrowing and float conversion use the destination interval before conversion", () => {
    const output = compile({ "main.ts": `
        export function small(x: int64): int8 { return checked(int8(x)); }
        export function wide(x: float64): uint64 { return uint64(x); }
        export function roundTrip(x: uint64): uint32 { return uint32(x); }
    ` }, { names: ["small", "wide", "roundTrip"] });
    exercise(output, `
        assert.equal(api.small(-128n), -128);
        assert.equal(api.small(127n), 127);
        for (const n of [-129n, 128n, 4294967296n]) {
            assert.throws(() => api.small(n), {category:"Overflow", operation:"Convert"});
        }
        for (const n of [Infinity, -Infinity, NaN, -1, 2 ** 64]) {
            assert.throws(() => api.wide(n), {category:"ConversionRange", operation:"Convert"});
        }
        assert.equal(api.wide(-0.75), 0n);
        assert.equal(api.wide(17.99), 17n);
        assert.equal(api.roundTrip(9007199254740993n), 1);
    `);
});

test("binary32 rounds once per operation, including uint64 conversion at a double-rounding boundary", () => {
    const source = `
        export function exact(n: uint64): float32 { return float32(n); }
        export function via(n: uint64): float32 { return float32(float64(n)); }
        export function sum(n: float32): float32 { return n + 1; }
        export function cancel(n: float32): float32 { return (n + 1) - n; }
        export function halve(n: float32): float32 { return n / 2; }
        export function negate(n: float32): float32 { return -n; }
        export function div(n: float32, d: float32): float32 { return n / d; }
        export function same(n: float32): boolean { return n === n; }
        export function lower(n: float32): boolean { return n < 1; }
    `;
    const vectors = [
        ["exact(9_223_372_586_610_589_697)", 0x5f000001n],
        ["via(9_223_372_586_610_589_697)", 0x5f000000n],
        ["sum(16777216)", 0x4b800000n],
        ["sum(16777218)", 0x4b800002n],
        ["cancel(16777216)", 0n],
        ["halve(1.1754943508222875e-38)", 0x00400000n],
        ["negate(0.0)", 0x80000000n],
        ["div(1.0, 0.0)", 0x7f800000n],
    ];
    const names = ["exact", "via", "sum", "cancel", "halve", "negate", "div", "same", "lower"];
    const output = library(source, names, vectors.map(([expression, bits]) => ["float32", expression, bits]));
    exercise(output, `
        const bits = n => new Uint32Array(new Float32Array([n]).buffer)[0];
        const n = 9_223_372_586_610_589_697n;
        assert.equal(bits(api.exact(n)), 0x5f000001);
        assert.equal(bits(api.via(n)), 0x5f000000);
        assert.equal(api.sum(16777216), 16777216);
        assert.equal(api.sum(16777218), 16777220);
        assert.equal(api.cancel(16777216), 0);
        assert.equal(api.halve(2 ** -126), 2 ** -127);
        assert.ok(Object.is(api.negate(0), -0));
        assert.equal(api.div(1, -0), -Infinity);
        const nan = api.div(0, 0);
        assert.ok(Number.isNaN(nan));
        assert.equal(api.same(nan), false);
        assert.equal(api.lower(nan), false);
    `);
});

// Pass each operand through an exported parameter so no pair can be folded at compile time.
// Every mathematical result is exact in the reference domain before reduction to a byte.
for (const type of ["int8", "uint8"]) {
    test(type + " arithmetic on all 65,536 ordered pairs", () => {
        const output = compile({ "main.ts": `
            export function add(x: ${type}, y: ${type}): ${type} { return x + y; }
            export function sub(x: ${type}, y: ${type}): ${type} { return x - y; }
            export function mul(x: ${type}, y: ${type}): ${type} { return x * y; }
            export function div(x: ${type}, y: ${type}): ${type} { return x / y; }
            export function rem(x: ${type}, y: ${type}): ${type} { return x % y; }
        ` }, { names: ["add", "sub", "mul", "div", "rem"] });
        exercise(output, `
            const min = ${type === "int8" ? -128 : 0};
            const byte = n => Number((n - BigInt(min) + 65536n) % 256n) + min;
            for (let a = min; a < min + 256; a++) {
                for (let b = min; b < min + 256; b++) {
                    const x = BigInt(a), y = BigInt(b);
                    const args = "(" + a + ", " + b + ")";
                    assert.equal(api.add(a, b), byte(x + y), "add" + args);
                    assert.equal(api.sub(a, b), byte(x - y), "sub" + args);
                    assert.equal(api.mul(a, b), byte(x * y), "mul" + args);
                    if (b === 0) {
                        assert.throws(() => api.div(a, b), { category: "ZeroDivisor", operation: "Divide" }, args);
                        assert.throws(() => api.rem(a, b), { category: "ZeroDivisor", operation: "Remainder" }, args);
                    } else {
                        assert.equal(api.div(a, b), byte(x / y), "div" + args);
                        assert.equal(api.rem(a, b), Number(x % y), "rem" + args);
                    }
                }
            }
        `);
    });
}
