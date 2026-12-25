import { awaitPromise } from "./promise.mjs";
import { Item, startSequence } from "./sequence.mjs";

// Nobody waits for the end of what a native file does then, so its error has no receiver.
function stop(iterator) {
    try {
        Promise.resolve(iterator.return?.()).catch(() => {});
    } catch {
        // `return` failed at once.
    }
}

// The body of a sequence that asks for one item after the other. The first `yield` is before the first request, so closing the
// sequence reaches the iterator also if nobody asked.
function* items(iterator, receive, release) {
    const item = step => receive === null ? step.value : receive(step.value);
    const late = release === null ? null : step => { if (!step.done) release(item(step)); };
    let open = true;
    try {
        yield;
        for (;;) {
            let step;
            try {
                step = yield awaitPromise(iterator.next(), null, late);
            } catch (error) {
                open = false;
                throw error;
            }
            if (step.done) {
                open = false;
                return;
            }
            yield new Item(item(step));
        }
    } finally {
        if (open) stop(iterator);
    }
}

// An async iterable of a native file as a sequence of the program. `receive` converts an item, and `release` releases it after
// that. Each can be null.
export function sequenceFrom(iterable, receive, release) {
    const frame = items(iterable[Symbol.asyncIterator](), receive, release);
    frame.next();
    return startSequence(frame, release);
}

// A sequence of the program whose items are converted for a native file.
export function sequenceTo(sequence, give) {
    const iterator = sequence[Symbol.asyncIterator]();
    return {
        async next() {
            const { done, value } = await iterator.next();
            return done ? { done, value } : { done, value: give(value) };
        },
        return: value => iterator.return(value),
        [Symbol.asyncIterator]() { return this; },
    };
}

// A plain sequence whose items are converted, in both directions.
export function itemsOf(sequence, change) {
    return {
        next() {
            const { done, value } = sequence.next();
            return done ? { done, value } : { done, value: change(value) };
        },
        return: value => sequence.return(value),
        [Symbol.iterator]() { return this; },
    };
}
