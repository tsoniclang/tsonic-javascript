// The body of an async generator is a JavaScript generator. It yields an `Item` to give one, and a task to wait for it.
export class Item {
    constructor(value) {
        this.done = false;
        this.value = value;
    }
}

const last = { done: true, value: null };
const end = () => ({ ok: true, value: last });

// `next()` opens a request and gives the sequence itself, which can be waited for like a task. The states are "idle" (not
// started, or at an item), "running", "waiting" for a task, and "ended".
class AsyncSequence {
    #frame;
    #release;
    #state = "idle";
    #child = null;
    // Whether somebody has asked and has no answer yet, the answer if it is there, and who gets it.
    #open = false;
    #outcome = null;
    #consumer = null;
    #closing = false;
    #receive = outcome => this.#resume(outcome);

    constructor(frame, release) {
        this.#frame = frame;
        this.#release = release;
    }

    next() {
        if (this.#open || this.#state === "running") throw new Error("SequenceBusy");
        this.#open = true;
        if (this.#state === "ended") this.#outcome = end();
        else this.#resume(null);
        return this;
    }

    take(consumer) {
        if (!this.#open || this.#consumer !== null) throw new Error("TaskConsumed");
        this.#consumer = consumer;
        if (this.#outcome !== null) this.#schedule();
    }

    // Ends the waiting, releases an item that nobody took, and runs the cleanup of the body. An open request gets the end.
    close() {
        if (this.#state === "running") {
            this.#closing = true;
            return;
        }
        const outcome = this.#outcome;
        // A request that nobody waits for is over.
        if (this.#consumer !== null) this.#answer(end());
        else {
            this.#open = false;
            this.#outcome = null;
        }
        try {
            if (outcome !== null && outcome.value instanceof Item) this.#discard(outcome.value);
        } finally {
            this.#finish();
        }
    }

    #discard(item) { if (this.#release !== null) this.#release(item.value); }

    #finish() {
        const ended = this.#state === "ended", child = this.#child;
        this.#state = "ended";
        this.#child = null;
        if (ended) return;
        try {
            if (child !== null) child.close();
        } finally {
            if (!this.#frame.return().done) throw new Error("SuspendingClose");
        }
    }

    // A second answer takes the place of one that was not delivered.
    #answer(outcome) {
        const first = this.#outcome === null;
        this.#outcome = outcome;
        if (first && this.#consumer !== null) this.#schedule();
    }

    #schedule() { queueMicrotask(() => this.#deliver()); }

    #deliver() {
        const outcome = this.#outcome, consumer = this.#consumer;
        this.#open = false;
        this.#outcome = null;
        this.#consumer = null;
        consumer(outcome);
    }

    #resume(outcome) {
        if (this.#state === "ended") return;
        this.#state = "running";
        this.#child = null;
        let step;
        try {
            if (outcome === null) step = this.#frame.next();
            else step = outcome.ok ? this.#frame.next(outcome.value) : this.#frame.throw(outcome.value);
        } catch (error) {
            this.#state = "ended";
            this.#answer({ ok: false, value: error });
            return;
        }
        const item = !step.done && step.value instanceof Item;
        this.#state = step.done ? "ended" : item ? "idle" : "waiting";
        if (this.#state === "waiting") this.#child = step.value;
        if (this.#closing) this.#stop(item ? step.value : null);
        else if (step.done) this.#answer(end());
        else if (item) this.#answer({ ok: true, value: step.value });
        else this.#child.take(this.#receive);
    }

    // The body has closed its own sequence, for example through a function of a library.
    #stop(item) {
        let outcome = end();
        try {
            if (item !== null) this.#discard(item);
            this.#finish();
        } catch (error) {
            outcome = { ok: false, value: error };
        }
        this.#answer(outcome);
    }

    // For a caller in JavaScript. It shares the state, so a second request before the first item fails here too.
    [Symbol.asyncIterator]() {
        return {
            next: () => new Promise((resolve, reject) => this.next().take(({ ok, value }) => {
                if (ok) resolve(value.done ? { done: true, value: undefined } : { done: false, value: value.value });
                else reject(value);
            })),
            return: async value => {
                this.close();
                return { done: true, value };
            },
            [Symbol.asyncIterator]() { return this; },
        };
    }
}

// `release` drops an item that nobody took. It is null if an item needs no release.
export function startSequence(frame, release) { return new AsyncSequence(frame, release); }
