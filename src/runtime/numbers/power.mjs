// The factor is multiplied by itself only while a digit of the exponent is left.

// The low 32 bits, as a signed number.
export function power(base, exponent) {
    let result = 1;
    for (let factor = base, rest = exponent; rest !== 0; rest >>>= 1) {
        if ((rest & 1) !== 0) result = Math.imul(result, factor);
        factor = Math.imul(factor, factor);
    }
    return result;
}

// The low 64 bits, without a sign.
export function powerWide(base, exponent) {
    let result = 1n;
    for (let factor = base, rest = exponent; rest !== 0; rest >>>= 1) {
        if ((rest & 1) !== 0) result = BigInt.asUintN(64, result * factor);
        factor = BigInt.asUintN(64, factor * factor);
    }
    return result;
}

// Exact up to 2^53. A larger result is rounded or infinite, and stays larger.
export function exactPower(base, exponent) {
    let result = 1;
    for (let factor = base, rest = exponent; rest !== 0; rest >>>= 1) {
        if ((rest & 1) !== 0) result *= factor;
        factor *= factor;
    }
    return result;
}

// From the exponent 64 on only 0, 1 and -1 have a result of 64 bits, and it depends on whether the exponent is odd.
export function exactPowerWide(base, exponent) {
    return base ** BigInt(exponent < 64 ? exponent : 64 + exponent % 2);
}
