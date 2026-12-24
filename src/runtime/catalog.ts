import type { ImplicitlyCopyable } from "@platform/core";

// A file of the runtime, and the ones that it imports. Those can need another one, which the file can import too.
class RuntimeFile implements ImplicitlyCopyable {
    readonly name: string;
    readonly needs: string | null;
    readonly also: string | null;

    constructor(name: string, needs: string | null, also: string | null) {
        this.name = name;
        this.needs = needs;
        this.also = also;
    }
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

const faultFile = new RuntimeFile("fault.mjs", null, null);
const roundFile = new RuntimeFile("round.mjs", null, null);
const powerFile = new RuntimeFile("power.mjs", null, null);
const arrayFile = new RuntimeFile("array.mjs", null, null);
const taskFile = new RuntimeFile("task.mjs", null, null);
const releaseFile = new RuntimeFile("release.mjs", null, null);
const atomicFile = new RuntimeFile("atomic.mjs", null, null);
const mutexFile = new RuntimeFile("mutex.mjs", faultFile.name, null);
const mutexWorkerFile = new RuntimeFile("mutex-worker.mjs", faultFile.name, null);
const sharedFile = new RuntimeFile("shared.mjs", null, null);
const sharedWorkerFile = new RuntimeFile("shared-worker.mjs", null, null);
const bytesFile = new RuntimeFile("bytes.mjs", null, null);
const sliceFile = new RuntimeFile("slice.mjs", faultFile.name, null);
const mapFile = new RuntimeFile("map.mjs", faultFile.name, null);
const textFile = new RuntimeFile("text.mjs", faultFile.name, null);
const lettersFile = new RuntimeFile("letters.mjs", null, null);
const positionFile = new RuntimeFile("position.mjs", faultFile.name, null);
const libraryFile = new RuntimeFile("library.mjs", null, null);
const promiseFile = new RuntimeFile("promise.mjs", libraryFile.name, null);
const sequenceFile = new RuntimeFile("sequence.mjs", null, null);
const iterableFile = new RuntimeFile("iterable.mjs", promiseFile.name, sequenceFile.name);
const patternFile = new RuntimeFile("pattern.mjs", positionFile.name, null);
// `scripts/pattern-reader.mjs` makes it from the frontend.
const readerFile = new RuntimeFile("reader.mjs", null, null);
const patternTextFile = new RuntimeFile("pattern-text.mjs", readerFile.name, null);

// What a file needs that another one needs.
export function needsOf(name: string): string | null {
    if (name === promiseFile.name) return promiseFile.needs;
    return name === positionFile.name ? positionFile.needs : null;
}

export const runtimeDivisor = new RuntimeFunction(faultFile, "divisor");
export const runtimeOverflow = new RuntimeFunction(faultFile, "overflow");
export const runtimeShift = new RuntimeFunction(faultFile, "shift");
export const runtimeConversion = new RuntimeFunction(faultFile, "conversion");
export const runtimeBounds = new RuntimeFunction(faultFile, "bounds");
export const runtimeUncopied = new RuntimeFunction(faultFile, "uncopied");
export const runtimeForeign = new RuntimeFunction(faultFile, "foreign");
export const runtimeRound32 = new RuntimeFunction(roundFile, "round32");
export const runtimePower = new RuntimeFunction(powerFile, "power");
export const runtimePowerWide = new RuntimeFunction(powerFile, "powerWide");
export const runtimeExactPower = new RuntimeFunction(powerFile, "exactPower");
export const runtimeExactPowerWide = new RuntimeFunction(powerFile, "exactPowerWide");
export const runtimeChange = new RuntimeFunction(arrayFile, "change");
export const runtimeCutList = new RuntimeFunction(arrayFile, "cutList");
export const runtimeResizeList = new RuntimeFunction(arrayFile, "resizeList");
export const runtimeAppendAll = new RuntimeFunction(arrayFile, "appendAll");
export const runtimeGaps = new RuntimeFunction(arrayFile, "gaps");
export const runtimeLeaveOut = new RuntimeFunction(arrayFile, "leaveOut");
export const runtimeStartTask = new RuntimeFunction(taskFile, "startTask");
export const runtimeUnwind = new RuntimeFunction(releaseFile, "unwind");
export const runtimeUnwindClosure = new RuntimeFunction(releaseFile, "unwindClosure");
export const runtimeCreateAtomic = new RuntimeFunction(atomicFile, "createAtomic");
export const runtimeCreateMutex = new RuntimeFunction(mutexFile, "createMutex");
export const runtimeLock = new RuntimeFunction(mutexFile, "lock");
export const runtimeUnlock = new RuntimeFunction(mutexFile, "unlock");
export const runtimeCreateMutexAcross = new RuntimeFunction(mutexWorkerFile, "createMutexAcross");
export const runtimeLockAcross = new RuntimeFunction(mutexWorkerFile, "lockAcross");
export const runtimeUnlockAcross = new RuntimeFunction(mutexWorkerFile, "unlockAcross");
export const runtimeShare = new RuntimeFunction(sharedFile, "share");
export const runtimeRetain = new RuntimeFunction(sharedFile, "retain");
export const runtimeUpgrade = new RuntimeFunction(sharedFile, "upgrade");
export const runtimeLeave = new RuntimeFunction(sharedFile, "leave");
export const runtimeShareAcross = new RuntimeFunction(sharedWorkerFile, "shareAcross");
export const runtimeKeepLocal = new RuntimeFunction(sharedWorkerFile, "keepLocal");
export const runtimeRetainAcross = new RuntimeFunction(sharedWorkerFile, "retainAcross");
export const runtimeUpgradeAcross = new RuntimeFunction(sharedWorkerFile, "upgradeAcross");
export const runtimeLeaveAcross = new RuntimeFunction(sharedWorkerFile, "leaveAcross");
export const runtimeMakeBytes = new RuntimeFunction(bytesFile, "makeBytes");
export const runtimeAddByte = new RuntimeFunction(bytesFile, "addByte");
export const runtimePopByte = new RuntimeFunction(bytesFile, "popByte");
export const runtimeRemoveByte = new RuntimeFunction(bytesFile, "removeByte");
export const runtimeInsertByte = new RuntimeFunction(bytesFile, "insertByte");
export const runtimeAppendBytes = new RuntimeFunction(bytesFile, "appendBytes");
export const runtimeClearBytes = new RuntimeFunction(bytesFile, "clearBytes");
export const runtimeDropBytes = new RuntimeFunction(bytesFile, "dropBytes");
export const runtimeReserveBytes = new RuntimeFunction(bytesFile, "reserveBytes");
export const runtimeResizeBytes = new RuntimeFunction(bytesFile, "resizeBytes");
export const runtimeCopyPart = new RuntimeFunction(bytesFile, "copyPart");
export const runtimeBytesFrom = new RuntimeFunction(bytesFile, "bytesFrom");
export const runtimeCopyNumbers = new RuntimeFunction(bytesFile, "copyNumbers");
export const runtimeBytesOfNumbers = new RuntimeFunction(bytesFile, "bytesOfNumbers");
export const runtimePlainBytes = new RuntimeFunction(bytesFile, "plainBytes");
export const runtimeTakeBytes = new RuntimeFunction(bytesFile, "takeBytes");
export const runtimeViewOf = new RuntimeFunction(bytesFile, "viewOf");
export const runtimePartOf = new RuntimeFunction(sliceFile, "partOf");
export const runtimeCheckPart = new RuntimeFunction(sliceFile, "checkPart");
export const runtimeExchange = new RuntimeFunction(sliceFile, "exchange");
export const runtimeElementsOf = new RuntimeFunction(sliceFile, "elementsOf");
export const runtimeJoinPart = new RuntimeFunction(sliceFile, "joinPart");
export const runtimeEntry = new RuntimeFunction(mapFile, "entry");
export const runtimeGet = new RuntimeFunction(mapFile, "get");
export const runtimePut = new RuntimeFunction(mapFile, "put");
export const runtimeReplace = new RuntimeFunction(mapFile, "replace");
export const runtimeTake = new RuntimeFunction(mapFile, "take");
export const runtimeInclude = new RuntimeFunction(mapFile, "include");
export const runtimeClearMap = new RuntimeFunction(mapFile, "clearMap");
export const runtimeSpreadMap = new RuntimeFunction(mapFile, "spreadMap");
export const runtimeFirst = new RuntimeFunction(mapFile, "first");
export const runtimeFollowing = new RuntimeFunction(mapFile, "following");
export const runtimeCompareText = new RuntimeFunction(textFile, "compareText");
export const runtimeCountCharacters = new RuntimeFunction(textFile, "countCharacters");
export const runtimeCountBytes = new RuntimeFunction(textFile, "countBytes");
export const runtimeTrimText = new RuntimeFunction(textFile, "trimText");
export const runtimeUpperText = new RuntimeFunction(lettersFile, "upperText");
export const runtimeLowerText = new RuntimeFunction(lettersFile, "lowerText");
export const runtimeSplitText = new RuntimeFunction(textFile, "splitText");
export const runtimeReplaceText = new RuntimeFunction(textFile, "replaceText");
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
export const runtimeFoundUnknown = new RuntimeFunction(libraryFile, "foundUnknown");
export const runtimeReadText = new RuntimeFunction(libraryFile, "readText");
export const runtimeReadTruth = new RuntimeFunction(libraryFile, "readTruth");
export const runtimeReadWhole = new RuntimeFunction(libraryFile, "readWhole");
export const runtimeReadWideWhole = new RuntimeFunction(libraryFile, "readWideWhole");
export const runtimeReadFloat = new RuntimeFunction(libraryFile, "readFloat");
export const runtimeKeepRelease = new RuntimeFunction(libraryFile, "keepRelease");
export const runtimeAwaitPromise = new RuntimeFunction(promiseFile, "awaitPromise");
export const runtimePromiseOf = new RuntimeFunction(promiseFile, "promiseOf");
export const runtimeItem = new RuntimeFunction(sequenceFile, "Item");
export const runtimeStartSequence = new RuntimeFunction(sequenceFile, "startSequence");
export const runtimeItemsOf = new RuntimeFunction(iterableFile, "itemsOf");
export const runtimeSequenceFrom = new RuntimeFunction(iterableFile, "sequenceFrom");
export const runtimeSequenceTo = new RuntimeFunction(iterableFile, "sequenceTo");
export const runtimeTest = new RuntimeFunction(patternFile, "test");
export const runtimeSearch = new RuntimeFunction(patternFile, "search");
export const runtimeMatches = new RuntimeFunction(patternFile, "matches");
export const runtimeSwap = new RuntimeFunction(patternFile, "swap");
export const runtimeSwapAll = new RuntimeFunction(patternFile, "swapAll");
export const runtimeRewrite = new RuntimeFunction(patternFile, "rewrite");
export const runtimeRewriteAll = new RuntimeFunction(patternFile, "rewriteAll");
export const runtimeDivide = new RuntimeFunction(patternFile, "divide");
export const runtimeMatchStart = new RuntimeFunction(patternFile, "matchStart");
export const runtimeMatchEnd = new RuntimeFunction(patternFile, "matchEnd");
export const runtimeGroupText = new RuntimeFunction(patternFile, "groupText");
export const runtimeGroupStart = new RuntimeFunction(patternFile, "groupStart");
export const runtimeGroupEnd = new RuntimeFunction(patternFile, "groupEnd");
export const runtimeNamedText = new RuntimeFunction(patternFile, "namedText");
export const runtimeNamedStart = new RuntimeFunction(patternFile, "namedStart");
export const runtimeNamedEnd = new RuntimeFunction(patternFile, "namedEnd");
export const runtimeCreatePattern = new RuntimeFunction(patternTextFile, "createPattern");
