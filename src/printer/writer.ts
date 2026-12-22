import { appendText, createText, finishText, type TextPieces } from "@platform/unicode";
import type { mut, uint32 } from "tsonic/core";

// Text only grows. Nothing is read back or indented a second time.
export class Writer {
    private pieces: TextPieces;
    private depth: uint32;

    constructor() {
        this.pieces = createText();
        this.depth = 0;
    }

    text(this: mut<Writer>, part: string): void { appendText(this.pieces, part); }

    line(this: mut<Writer>): void {
        appendText(this.pieces, "\n");
        for (let level: uint32 = 0; level < this.depth; level += 1) appendText(this.pieces, "    ");
    }

    open(this: mut<Writer>): void {
        appendText(this.pieces, "{");
        this.depth += 1;
    }

    close(this: mut<Writer>): void {
        this.depth -= 1;
        this.line();
        appendText(this.pieces, "}");
    }

    finish(): string { return finishText(this.pieces); }
}
