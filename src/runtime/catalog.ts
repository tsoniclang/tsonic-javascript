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
const mutexFile = new RuntimeFile("mutex.mjs", faultFile.name);
const sharedFile = new RuntimeFile("shared.mjs", null);
const sharedWorkerFile = new RuntimeFile("shared-worker.mjs", null);
const workerFile = new RuntimeFile("worker.mjs", null);
const bytesFile = new RuntimeFile("bytes.mjs", null);
const sliceFile = new RuntimeFile("slice.mjs", faultFile.name);
const mapFile = new RuntimeFile("map.mjs", faultFile.name);
const textFile = new RuntimeFile("text.mjs", faultFile.name);
const positionFile = new RuntimeFile("position.mjs", faultFile.name);
const libraryFile = new RuntimeFile("library.mjs", null);
const promiseFile = new RuntimeFile("promise.mjs", libraryFile.name);
const sequenceFile = new RuntimeFile("sequence.mjs", null);

export const runtimeDivisor = new RuntimeFunction(faultFile, "divisor");
export const runtimeOverflow = new RuntimeFunction(faultFile, "overflow");
export const runtimeShift = new RuntimeFunction(faultFile, "shift");
export const runtimeConversion = new RuntimeFunction(faultFile, "conversion");
export const runtimeBounds = new RuntimeFunction(faultFile, "bounds");
export const runtimeForeign = new RuntimeFunction(faultFile, "foreign");
export const runtimeRound32 = new RuntimeFunction(roundFile, "round32");
export const runtimeChange = new RuntimeFunction(arrayFile, "change");
export const runtimeCutList = new RuntimeFunction(arrayFile, "cutList");
export const runtimeResizeList = new RuntimeFunction(arrayFile, "resizeList");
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
export const runtimeMakeBytes = new RuntimeFunction(bytesFile, "makeBytes");
export const runtimeAddByte = new RuntimeFunction(bytesFile, "addByte");
export const runtimePopByte = new RuntimeFunction(bytesFile, "popByte");
export const runtimeRemoveByte = new RuntimeFunction(bytesFile, "removeByte");
export const runtimeClearBytes = new RuntimeFunction(bytesFile, "clearBytes");
export const runtimeReserveBytes = new RuntimeFunction(bytesFile, "reserveBytes");
export const runtimeResizeBytes = new RuntimeFunction(bytesFile, "resizeBytes");
export const runtimeCopyPart = new RuntimeFunction(bytesFile, "copyPart");
export const runtimeBytesFrom = new RuntimeFunction(bytesFile, "bytesFrom");
export const runtimeCheckPart = new RuntimeFunction(sliceFile, "checkPart");
export const runtimeJoinPart = new RuntimeFunction(sliceFile, "joinPart");
export const runtimeEntry = new RuntimeFunction(mapFile, "entry");
export const runtimePut = new RuntimeFunction(mapFile, "put");
export const runtimeTake = new RuntimeFunction(mapFile, "take");
export const runtimeCompareText = new RuntimeFunction(textFile, "compareText");
export const runtimeCountCharacters = new RuntimeFunction(textFile, "countCharacters");
export const runtimeCountBytes = new RuntimeFunction(textFile, "countBytes");
export const runtimeTrimText = new RuntimeFunction(textFile, "trimText");
export const runtimeSplitText = new RuntimeFunction(textFile, "splitText");
export const runtimeEncodeText = new RuntimeFunction(textFile, "encodeText");
export const runtimeDecodeText = new RuntimeFunction(textFile, "decodeText");
export const runtimeTextOfCode = new RuntimeFunction(textFile, "textOfCode");
export const runtimeShowDouble = new RuntimeFunction(textFile, "showDouble");
export const runtimeShowSingle = new RuntimeFunction(textFile, "showSingle");
export const runtimeReadInteger = new RuntimeFunction(textFile, "readInteger");
export const runtimeReadWide = new RuntimeFunction(textFile, "readWide");
export const runtimeReadDouble = new RuntimeFunction(textFile, "readDouble");
export const runtimeReadSingle = new RuntimeFunction(textFile, "readSingle");
export const runtimeStartOf = new RuntimeFunction(positionFile, "startOf");
export const runtimeEndOf = new RuntimeFunction(positionFile, "endOf");
export const runtimePlaceIn = new RuntimeFunction(positionFile, "placeIn");
export const runtimeFindText = new RuntimeFunction(positionFile, "findText");
export const runtimeFindLast = new RuntimeFunction(positionFile, "findLast");
export const runtimeAfterText = new RuntimeFunction(positionFile, "afterText");
export const runtimeCodeAt = new RuntimeFunction(positionFile, "codeAt");
export const runtimeNextPlace = new RuntimeFunction(positionFile, "nextPlace");
export const runtimePreviousPlace = new RuntimeFunction(positionFile, "previousPlace");
export const runtimeSliceText = new RuntimeFunction(positionFile, "sliceText");
export const runtimePlaceAt = new RuntimeFunction(positionFile, "placeAt");
export const runtimeTextFrom = new RuntimeFunction(libraryFile, "textFrom");
export const runtimeErrorFrom = new RuntimeFunction(libraryFile, "errorFrom");
export const runtimeReadText = new RuntimeFunction(libraryFile, "readText");
export const runtimeReadTruth = new RuntimeFunction(libraryFile, "readTruth");
export const runtimeReadWhole = new RuntimeFunction(libraryFile, "readWhole");
export const runtimeReadWideWhole = new RuntimeFunction(libraryFile, "readWideWhole");
export const runtimeReadFloat = new RuntimeFunction(libraryFile, "readFloat");
export const runtimeAwaitPromise = new RuntimeFunction(promiseFile, "awaitPromise");
export const runtimePromiseOf = new RuntimeFunction(promiseFile, "promiseOf");
export const runtimeItem = new RuntimeFunction(sequenceFile, "Item");
export const runtimeStartSequence = new RuntimeFunction(sequenceFile, "startSequence");
