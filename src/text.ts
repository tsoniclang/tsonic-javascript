// Seed text and numeric primitives. No source syntax is parsed here.
export function quote(text: string): string {
    return JSON.stringify(text).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
}

export function decimal(value: number): string { return String(value); }

export function floating(high: number, low: number, single: boolean): string {
    const words = new DataView(new ArrayBuffer(8));
    words.setUint32(0, low, true);
    words.setUint32(4, high, true);
    const value = single ? words.getFloat32(0, true) : words.getFloat64(0, true);
    if (Object.is(value, -0)) return "(-0)";
    if (Number.isNaN(value)) return "(0/0)";
    if (!Number.isFinite(value)) return value < 0 ? "(-1/0)" : "(1/0)";
    return value < 0 ? "(" + decimal(value) + ")" : decimal(value);
}

export function wide(high: number, low: number, signed: boolean): string {
    const bits = (BigInt(high) << 32n) | BigInt(low);
    const value = signed ? BigInt.asIntN(64, bits) : bits;
    return value < 0n ? "(" + String(value) + "n)" : String(value) + "n";
}

export function identifier(text: string): boolean {
    return /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u.test(text)
        && !/^(?:arguments|eval|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield)$/.test(text);
}

export function bindingName(source: string, prefix: string, slot: number): string {
    if (identifier(source) && !/^(?:Math|Number|BigInt|Array|Object|Error|RangeError|Atomics|DataView|queueMicrotask|SharedArrayBuffer|globalThis|[A-Za-z0-9]+Array)$/.test(source)) return source;
    return prefix + "binding" + decimal(slot);
}

export function item<Value>(rows: readonly Value[], index: number): Value {
    const value = rows[index];
    if (value === undefined) throw new Error("Missing target row");
    return value;
}
