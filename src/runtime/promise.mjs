import { errorFrom } from "./library.mjs";

// A promise of a library, or a value that it has already, as something that a task waits for. Closing it ends the waiting and not the work.
// A result that nobody gets is released.
class Arrival {
    #receive;
    #release;
    #consumer = null;
    #outcome = null;
    #closed = false;

    constructor(promise, receive, release) {
        this.#receive = receive;
        this.#release = release;
        Promise.resolve(promise).then(value => this.#arrive(true, value), error => this.#arrive(false, error));
    }

    take(consumer) {
        if (this.#closed || this.#consumer !== null) throw new Error("TaskConsumed");
        this.#consumer = consumer;
        if (this.#outcome !== null) queueMicrotask(() => this.#deliver());
    }

    close() {
        const outcome = this.#outcome;
        this.#end();
        if (outcome !== null) this.#drop(outcome.ok, outcome.value);
    }

    #end() {
        this.#closed = true;
        this.#consumer = null;
        this.#outcome = null;
    }

    #drop(ok, value) {
        if (ok && this.#release !== null) this.#release(this.#receive === null ? value : this.#receive(value));
    }

    #arrive(ok, value) {
        if (this.#closed) {
            this.#drop(ok, value);
            return;
        }
        this.#outcome = { ok, value };
        if (this.#consumer !== null) this.#deliver();
    }

    #deliver() {
        if (this.#closed) return;
        const consumer = this.#consumer, { ok, value } = this.#outcome;
        this.#end();
        let outcome;
        try {
            outcome = ok ? { ok, value: this.#receive === null ? value : this.#receive(value) } : { ok, value: errorFrom(value) };
        } catch (error) {
            outcome = { ok: false, value: errorFrom(error) };
        }
        consumer(outcome);
    }
}

// `receive` converts the value that the library gives, and `release` releases it after that. Each can be null.
export function awaitPromise(promise, receive, release) { return new Arrival(promise, receive, release); }

// A task as a promise for a library or a native file. `start` gives the task. If it fails, the promise is rejected too. `give`
// converts the result, or is null.
export function promiseOf(start, give) {
    return new Promise((resolve, reject) => start().take(({ ok, value }) => {
        try {
            if (ok) resolve(give === null ? value : give(value)); else reject(value);
        } catch (error) {
            reject(error);
        }
    }));
}
