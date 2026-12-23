// The body of an async generator is a JavaScript generator. It yields an `Item` to give one, and a task to wait for it.
export class Item {
    constructor(value) { this.value = value; }
}

const ended = () => ({ ok: true, value: { done: true, value: null } });

// The answer to one `next()`: a task whose result is { done, value }.
class Request {
    #sequence;
    #consumer = null;
    #outcome = null;
    #closed = false;

    constructor(sequence) { this.#sequence = sequence; }

    take(consumer) {
        if (this.#closed || this.#consumer !== null) throw new Error("TaskConsumed");
        this.#consumer = consumer;
        if (this.#outcome !== null) this.#schedule();
    }

    // The sequence keeps what has arrived for the next request.
    close() {
        if (this.#closed) return;
        this.#closed = true;
        this.#consumer = null;
        this.#sequence.leave(this.#outcome);
    }

    settle(outcome) {
        const first = this.#outcome === null;
        this.#outcome = outcome;
        if (first && this.#consumer !== null) this.#schedule();
    }

    // Takes back an item that the consumer does not have yet.
    recall() { return this.#outcome; }

    #schedule() { queueMicrotask(() => this.#deliver()); }

    #deliver() {
        if (this.#closed) return;
        this.#closed = true;
        const consumer = this.#consumer;
        this.#consumer = null;
        this.#sequence.leave(null);
        consumer(this.#outcome);
    }
}

// The states are: "new", "running", "waiting" for a task, "idle" at an item, and "ended".
class AsyncSequence {
    #frame;
    #releaseItem;
    #releaseInputs;
    #state = "new";
    #child = null;
    #request = null;
    // What arrived when nobody asked, because the request was closed.
    #ready = null;
    #closing = false;
    #receive = outcome => this.#resume(outcome);

    constructor(frame, releaseItem, releaseInputs) {
        this.#frame = frame;
        this.#releaseItem = releaseItem;
        this.#releaseInputs = releaseInputs;
    }

    next() {
        if (this.#request !== null || this.#state === "running") throw new Error("SequenceBusy");
        const request = this.#request = new Request(this), ready = this.#ready;
        if (ready !== null) {
            this.#ready = null;
            request.settle(ready);
        } else if (this.#state === "ended") request.settle(ended());
        else if (this.#state !== "waiting") this.#resume(null);
        return request;
    }

    // Called by a request that ends. It is not for the program.
    leave(outcome) {
        this.#request = null;
        this.#ready = outcome;
    }

    // Ends the waiting, releases an item that nobody took, and runs the cleanup of the body. A request that is open gets the end.
    close() {
        if (this.#state === "running") {
            this.#closing = true;
            return;
        }
        const request = this.#request, waiting = request === null ? this.#ready : request.recall();
        this.#ready = null;
        try {
            if (waiting !== null && waiting.ok && !waiting.value.done && this.#releaseItem !== null) this.#releaseItem(waiting.value.value);
        } finally {
            try {
                this.#end();
            } finally {
                if (request !== null) request.settle(ended());
            }
        }
    }

    #end() {
        const state = this.#state, child = this.#child;
        this.#state = "ended";
        this.#child = null;
        if (state === "ended") return;
        if (state === "new") {
            if (this.#releaseInputs !== null) this.#releaseInputs();
            return;
        }
        try {
            if (child !== null) child.close();
        } finally {
            if (!this.#frame.return().done) throw new Error("SuspendingClose");
        }
    }

    #arrive(outcome) { if (this.#request === null) this.#ready = outcome; else this.#request.settle(outcome); }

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
            this.#arrive({ ok: false, value: error });
            return;
        }
        const item = !step.done && step.value instanceof Item;
        this.#state = step.done ? "ended" : item ? "idle" : "waiting";
        if (this.#state === "waiting") this.#child = step.value;
        if (this.#closing) {
            this.#stop(item ? step.value : null);
            return;
        }
        if (step.done) this.#arrive(ended());
        else if (item) this.#arrive({ ok: true, value: { done: false, value: step.value.value } });
        else this.#child.take(this.#receive);
    }

    // The body has closed its own sequence, for example through a function of a library.
    #stop(item) {
        let outcome = ended();
        try {
            if (item !== null && this.#releaseItem !== null) this.#releaseItem(item.value);
            this.#end();
        } catch (error) {
            outcome = { ok: false, value: error };
        }
        this.#arrive(outcome);
    }

    // For a caller in JavaScript. It shares the state, so a second request before the first item fails here too.
    [Symbol.asyncIterator]() {
        return {
            next: () => new Promise((resolve, reject) => this.next().take(({ ok, value }) => {
                if (ok) resolve(value.done ? { done: true, value: undefined } : value); else reject(value);
            })),
            return: async value => {
                this.close();
                return { done: true, value };
            },
            [Symbol.asyncIterator]() { return this; },
        };
    }
}

// `releaseItem` drops an item that nobody took, and `releaseInputs` the inputs of a body that never ran. Each can be null.
export function startSequence(frame, releaseItem, releaseInputs) { return new AsyncSequence(frame, releaseItem, releaseInputs); }
