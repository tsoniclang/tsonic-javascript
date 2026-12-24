import { appendText, createText, finishText, type TextPieces } from "@platform/unicode";
import type { mut, uint32 } from "@platform/core";

// Text only grows. Nothing is read back or indented a second time.
export class Writer {
    private pieces: TextPieces;
    // What was appended since `record`.
    private copied: TextPieces;
    copies: boolean;
    depth: uint32;

    constructor() {
        this.pieces = createText();
        this.copied = createText();
        this.copies = false;
        this.depth = 0;
    }

    text(this: mut<Writer>, part: string): void {
        appendText(this.pieces, part);
        if (this.copies) appendText(this.copied, part);
    }

    // The text from here to `recorded`.
    record(this: mut<Writer>): void {
        this.copied = createText();
        this.copies = true;
    }

    recorded(this: mut<Writer>): string {
        this.copies = false;
        return finishText(this.copied);
    }

    line(this: mut<Writer>): void {
        this.text("\n");
        for (let level: uint32 = 0; level < this.depth; level += 1) this.text("    ");
    }

    open(this: mut<Writer>): void {
        this.text("{");
        this.depth += 1;
    }

    close(this: mut<Writer>): void {
        this.depth -= 1;
        this.line();
        this.text("}");
    }

    finish(): string { return finishText(this.pieces); }
}
