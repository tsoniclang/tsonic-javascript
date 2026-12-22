import { Microphone } from "./fixtures.js";
import { FixedArray } from "tsonic/collections";

export function readSamples<N extends comptime<uint32>>(
    microphone: mut<Microphone>
): FixedArray<float32, N> {
    let samples = new FixedArray<float32, N>();
    for (let index: uint32 = 0; index < N; index += 1) {
        samples[index] = microphone.read();
    }
    return move(samples);
}
