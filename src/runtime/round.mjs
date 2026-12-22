// Number(value) rounds to 53 bits first. Rounding that result to 24 bits can be wrong, so the 24 bits are taken here.
export function round32(value) {
    const magnitude = value < 0n ? -value : value;
    if (magnitude < 16777216n) return Number(value);
    let unit = 1n;
    while (magnitude >= unit * 16777216n) unit <<= 1n;
    const high = magnitude / unit;
    const twice = (magnitude % unit) * 2n;
    const up = twice > unit || (twice === unit && (high & 1n) !== 0n);
    const result = Number((up ? high + 1n : high) * unit);
    return value < 0n ? -result : result;
}
