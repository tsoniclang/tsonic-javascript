import { TextIndex } from "@base/text-index";
import type { mut, uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";

export const keyUnknown: uint32 = 0;
export const keyVaries: uint32 = 1;

// What is known about the key of an address: nothing yet, that it varies, or one constant.
export class Keys {
    private names: TextIndex;

    constructor() { this.names = new TextIndex(0xffff_fff0); }

    constant(this: mut<Keys>, name: string): uint32 {
        const position = this.names.intern(name);
        if (position === null) throw new Error("Too many names");
        return position + 2;
    }

    name(key: uint32): string | null { return key < 2 ? null : this.names.key(key - 2); }
}

export function joinKeys(left: uint32, right: uint32): uint32 {
    if (left === keyUnknown || left === right) return right;
    return right === keyUnknown ? left : keyVaries;
}
