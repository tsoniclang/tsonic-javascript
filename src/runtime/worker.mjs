import { isMainThread, Worker } from "node:worker_threads";

// Runs worker.mjs beside the runtime folder. The main thread of Node cannot wait for a lock, so it only starts the worker, and
// ends with its code.
export async function launch() {
    const program = new URL("../worker.mjs", import.meta.url);
    if (isMainThread) new Worker(program).once("exit", code => { process.exitCode = code; });
    else await import(program);
}
