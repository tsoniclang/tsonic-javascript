import type { ImplicitlyCopyable } from "@platform/core";

// A file of the runtime, and the one that it imports.
class RuntimeFile implements ImplicitlyCopyable {
    readonly name: string;
    readonly needs: string | null;

    constructor(name: string, needs: string | null) {
        this.name = name;
        this.needs = needs;
    }

    same(other: RuntimeFile): boolean { return this.name === other.name; }
}

class RuntimeFunction implements ImplicitlyCopyable {
    readonly file: RuntimeFile;
    readonly name: string;

    constructor(file: RuntimeFile, name: string) {
        this.file = file;
        this.name = name;
    }
}

export type { RuntimeFile, RuntimeFunction };

const faultFile = new RuntimeFile("fault.mjs", null);
const roundFile = new RuntimeFile("round.mjs", null);
const arrayFile = new RuntimeFile("array.mjs", null);
const taskFile = new RuntimeFile("task.mjs", null);
const atomicFile = new RuntimeFile("atomic.mjs", null);
const mutexFile = new RuntimeFile("mutex.mjs", "fault.mjs");
const sharedFile = new RuntimeFile("shared.mjs", null);
const sharedWorkerFile = new RuntimeFile("shared-worker.mjs", null);
const workerFile = new RuntimeFile("worker.mjs", null);

export const runtimeDivisor = new RuntimeFunction(faultFile, "divisor");
export const runtimeOverflow = new RuntimeFunction(faultFile, "overflow");
export const runtimeShift = new RuntimeFunction(faultFile, "shift");
export const runtimeConversion = new RuntimeFunction(faultFile, "conversion");
export const runtimeBounds = new RuntimeFunction(faultFile, "bounds");
export const runtimeRound32 = new RuntimeFunction(roundFile, "round32");
export const runtimeChange = new RuntimeFunction(arrayFile, "change");
export const runtimeStartTask = new RuntimeFunction(taskFile, "startTask");
export const runtimeCreateAtomic = new RuntimeFunction(atomicFile, "createAtomic");
export const runtimeCreateMutex = new RuntimeFunction(mutexFile, "createMutex");
export const runtimeLock = new RuntimeFunction(mutexFile, "lock");
export const runtimeUnlock = new RuntimeFunction(mutexFile, "unlock");
export const runtimeShare = new RuntimeFunction(sharedFile, "share");
export const runtimeRetain = new RuntimeFunction(sharedFile, "retain");
export const runtimeUpgrade = new RuntimeFunction(sharedFile, "upgrade");
export const runtimeLeave = new RuntimeFunction(sharedFile, "leave");
export const runtimeShareAcross = new RuntimeFunction(sharedWorkerFile, "shareAcross");
export const runtimeKeepLocal = new RuntimeFunction(sharedWorkerFile, "keepLocal");
export const runtimeRetainAcross = new RuntimeFunction(sharedWorkerFile, "retainAcross");
export const runtimeUpgradeAcross = new RuntimeFunction(sharedWorkerFile, "upgradeAcross");
export const runtimeLeaveAcross = new RuntimeFunction(sharedWorkerFile, "leaveAcross");
export const runtimeLaunch = new RuntimeFunction(workerFile, "launch");
