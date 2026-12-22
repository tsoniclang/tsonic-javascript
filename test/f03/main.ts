import { Pixel, Microphone, Recorder } from "./fixtures.js";
import { observe } from "./events.js";
import { readSamples } from "./samples.js";

function advance(target: mut<int32>): void { target += 1; }

export function main(): void {
    let pixel = new Pixel(41);
    let source = new Microphone();
    const recorder = new Recorder();
    advance(pixel.red);
    const first = readSamples<4>(source);
    const second = readSamples<4>(source);
    observe(pixel.red, first[0], second[0], source.count);
}
