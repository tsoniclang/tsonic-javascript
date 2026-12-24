export declare function note(): void;
class File {
    @drop end(this: mut<File>): void { note(); }
}
@reference class Node {
    file: File;
    next: Node | null;
    constructor(next: owned<Node | null>) { this.file = new File(); this.next = move(next); }
}
function build(length: int32): void {
    let first: Node | null = null;
    for (let i = 0; i < length; i += 1) { first = new Node(move(first)); }
}
export function chain(length: int32): boolean {
    try { build(length); } catch (error) { return false; }
    return true;
}
