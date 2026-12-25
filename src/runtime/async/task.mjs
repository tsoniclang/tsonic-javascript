// A task runs a generator that yields the tasks it waits for. The outcome is delivered once, in a microtask, to one
// consumer. Until then the task owns the outcome, and closing the task releases it.
class Task {
    #frame;
    #release;
    #child = null;
    #outcome = null;
    #consumer = null;
    #receive = null;
    #closed = false;

    constructor(frame, release) {
        this.#frame = frame;
        this.#release = release;
        this.#resume(null);
    }

    take(consumer) {
        if (this.#closed || this.#consumer !== null) throw new Error("TaskConsumed");
        this.#consumer = consumer;
        if (this.#outcome !== null) this.#schedule();
    }

    close() {
        if (this.#closed) return;
        this.#closed = true;
        this.#consumer = null;
        const outcome = this.#outcome;
        if (outcome !== null) {
            this.#outcome = null;
            if (outcome.ok) this.#discard(outcome.value);
            return;
        }
        const child = this.#child;
        this.#child = null;
        // A task of a platform may fail to close. The cleanup of this one runs in any case.
        try {
            if (child !== null) child.close();
        } finally {
            this.#unwind();
        }
    }

    #unwind() {
        const last = this.#frame.return();
        if (!last.done) throw new Error("SuspendingClose");
        this.#discard(last.value);
    }

    #discard(value) {
        if (value !== void 0 && this.#release !== null) this.#release(value);
    }

    #schedule() { queueMicrotask(() => this.#deliver()); }

    #deliver() {
        if (this.#closed) return;
        this.#closed = true;
        const outcome = this.#outcome;
        const consumer = this.#consumer;
        this.#outcome = null;
        this.#consumer = null;
        consumer(outcome);
    }

    #complete(ok, value) {
        this.#outcome = { ok, value };
        if (this.#consumer !== null) this.#schedule();
    }

    #resume(outcome) {
        if (this.#closed) return;
        this.#child = null;
        let step;
        try {
            if (outcome === null) step = this.#frame.next();
            else step = outcome.ok ? this.#frame.next(outcome.value) : this.#frame.throw(outcome.value);
        } catch (error) {
            this.#complete(false, error);
            return;
        }
        if (step.done) {
            this.#complete(true, step.value);
            return;
        }
        this.#child = step.value;
        this.#receive ??= result => this.#resume(result);
        this.#child.take(this.#receive);
    }
}

// `release` drops a result that nobody received, or is null if the result needs none.
export function startTask(frame, release) { return new Task(frame, release); }
