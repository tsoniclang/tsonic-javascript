import { parentPort, workerData } from "node:worker_threads";
import { lockAcross, unlockAcross } from "../../dist/runtime/mutex-worker.mjs";
import { leaveAcross, retainAcross, upgradeAcross } from "../../dist/runtime/shared-worker.mjs";

const load = (view, offset) => view.getFloat64(offset, true);
const store = (view, offset, value) => view.setFloat64(offset, value, true);
const site = { packageInstance: "project", source: "main.ts" };
const failure = run => {
    try { run(); return null; } catch (error) { return { ...error, message: error.message }; }
};
const jobs = {
    count({ mutex, rounds }) {
        for (let round = 0; round < rounds; round += 1) {
            const guard = lockAcross(mutex, load, "Lock", site, 1, 2);
            guard.value += 1;
            unlockAcross(guard, store);
        }
    },
    reenter({ mutex }) {
        const guard = lockAcross(mutex, load, "Lock", site, 3, 9);
        const twice = failure(() => lockAcross(mutex, load, "Lock", site, 3, 9));
        unlockAcross(guard, store);
        const broken = failure(() => lockAcross(mutex, () => { throw Error("Broken load"); }, "Lock", site, 3, 9));
        return { twice, broken, owner: Atomics.load(mutex.owner, 0) };
    },
    owners({ handle, rounds }) {
        let last = 0, refused = 0;
        for (let round = 0; round < rounds; round += 1) {
            retainAcross(handle);
            if (upgradeAcross(handle) === null) refused += 1;
            else if (leaveAcross(handle)) last += 1;
            if (leaveAcross(handle)) last += 1;
        }
        return { last, refused, final: leaveAcross(handle) };
    }
};
parentPort.postMessage(jobs[workerData.job](workerData) ?? null);
