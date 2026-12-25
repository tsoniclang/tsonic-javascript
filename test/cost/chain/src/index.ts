export declare function note(): void;
class File {
    @drop end(this: mut<File>): void { note(); }
}
// The file is released before the next node in `Node`, and after the whole rest of the chain in `Late`.
@reference class Node {
    next: Node | null;
    file: File;
    constructor(next: owned<Node | null>) { this.file = new File(); this.next = move(next); }
}
@reference class Late {
    file: File;
    next: Late | null;
    constructor(next: owned<Late | null>) { this.file = new File(); this.next = move(next); }
}
export function build(length: int32): Node | null {
    let first: Node | null = null;
    for (let i = 0; i < length; i += 1) first = new Node(move(first));
    return move(first);
}
export function buildLate(length: int32): Late | null {
    let first: Late | null = null;
    for (let i = 0; i < length; i += 1) first = new Late(move(first));
    return move(first);
}
export function close(first: owned<Node | null>): void {}
export function closeLate(first: owned<Late | null>): void {}
// Each task waits for the next one.
async function never(): Task<void> { while (true) await pause(); }
async function pause(): Task<void> {}
async function after(inner: owned<Task<void>>): Task<void> { const file = new File(); await move(inner); }
export function closeTasks(length: int32): void {
    let first = never();
    for (let i = 0; i < length; i += 1) first = after(move(first));
}
