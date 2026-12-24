import { errorFrom } from "./library.mjs";

// A promise of a library, or a value that it has already, as something that a task waits for. Closing it ends the waiting and not the work.
class Arrival {
    #receive;
    #consumer = null;
    #outcome = null;
    #closed = false;

    constructor(promise, receive) {
        this.#receive = receive;
        Promise.resolve(promise).then(value => this.#arrive(true, value), error => this.#arrive(false, error));
    }

    take(consumer) {
        if (this.#closed || this.#consumer !== null) throw new Error("TaskConsumed");
        this.#consumer = consumer;
        if (this.#outcome !== null) queueMicrotask(() => this.#deliver());
    }

    close() {
        this.#closed = true;
        this.#consumer = null;
        this.#outcome = null;
    }

    #arrive(ok, value) {
        if (this.#closed) return;
        this.#outcome = { ok, value };
        if (this.#consumer !== null) this.#deliver();
    }

    #deliver() {
        if (this.#closed) return;
        const consumer = this.#consumer, { ok, value } = this.#outcome;
        this.close();
        let outcome;
        try {
            outcome = ok ? { ok, value: this.#receive === null ? value : this.#receive(value) } : { ok, value: errorFrom(value) };
        } catch (error) {
            outcome = { ok: false, value: errorFrom(error) };
        }
        consumer(outcome);
    }
}

// `receive` converts the value that the library gives, or is null.
export function awaitPromise(promise, receive) { return new Arrival(promise, receive); }

// A task as a promise for a library. `give` converts the result, or is null.
export function promiseOf(task, give) {
    return new Promise((resolve, reject) => task.take(({ ok, value }) => {
        try {
            if (ok) resolve(give === null ? value : give(value)); else reject(value);
        } catch (error) {
            reject(error);
        }
    }));
}
