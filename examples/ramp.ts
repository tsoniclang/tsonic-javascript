import { FixedArray, Fin } from "tsonic/collections";

export class Ramp {
    position: float32;
    step: float32;

    constructor(position: float32, step: float32) {
        this.position = position;
        this.step = step;
    }

    next(this: mut<Ramp>): float32 {
        const sample = this.position;
        this.position += this.step;
        return sample;
    }
}

function render<N extends comptime<uint32>>(ramp: mut<Ramp>): FixedArray<float32, N> {
    let block = new FixedArray<float32, N>();
    for (let index: uint32 = 0; index < N; index += 1) {
        block[index] = ramp.next();
    }
    return move(block);
}

export function block128(ramp: mut<Ramp>): FixedArray<float32, 128> {
    return render<128>(ramp);
}

export function sampleAt(block: FixedArray<float32, 128>, index: uint32): float32 {
    const bounded = Fin.from<128>(index);
    if (bounded === null) return 0;
    return block[bounded];
}
