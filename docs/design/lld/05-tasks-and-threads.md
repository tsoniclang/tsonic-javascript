# 5. Tasks, sequences and threads

How a body that waits becomes a generator of JavaScript, and what runs it. The rules are in [part 9](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/09-concurrency.md) and [part 15](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/15-iteration-and-async.md) of the specification.

The frame is a generator and not an `async` function, because a task has to be closed: `return()` of a generator runs its `finally` blocks, and nothing of JavaScript ends an `async` function from outside.

## 1. Files

| File | Owns | Excludes |
| --- | --- | --- |
| emit/control/suspend | the function around a body that can wait, `Start`, `Await`, `Yield` | what is released when it is closed: that is `emit/control/scope` |
| emit/control/closing | which handlers an error passes while the body is closed, and the variable for it | |
| runtime/task.mjs | a task: its steps, its result, its close | |
| runtime/sequence.mjs | an async sequence, and `Item` | |
| runtime/promise.mjs | a `Promise` as something a task waits for, and a task as a `Promise` | |
| runtime/iterable.mjs | an async iterable as a sequence, and a sequence with converted items as an async iterable | |
| project/start | the start of a program | |

## 2. The frame

The body becomes a generator function. `Await` is `yield task`, `Yield` is `yield value`. In an async sequence `Yield` is `yield new Item(value)`, so that the runtime can tell an item from a task. An `Advance` that waits is `yield sequence.next()`. Closing a generator runs its `finally` blocks.

| Form | Output |
| --- | --- |
| task | an ordinary function with `return startTask(function* () { … }(), release);`. The parameters belong to the outer function. |
| sequence that owns something at `Start` | an ordinary function that creates the generator in place, calls `next()` once and returns it |
| any other sequence | `function* name(…) { … }`. `Start` is nothing. |
| async sequence | an ordinary function with `return startSequence(frame, release);`. `frame` is the generator, which has run up to its first `yield` if the body owns something at `Start`. |

`release` is the function for a result that nobody received, or `null` if a value of the result type needs no release. It is the hook of a class that has only a hook, otherwise the function of the type. The table of an interface value names its function in the same way.

A generator that has not started has no block to run, so closing it would release nothing. A sequence therefore begins with `Start`. Here it is a first `yield`, and the function calls `next()` once before it returns the generator. Closing it then runs the blocks around `Start`. If nothing has to be released there, closing a generator that has not started is already correct.

A `Sequence` is the generator. An item is `next().value`, the end is `next().done`, so an item `null` is not the end. An `async` method is a function with `startTask`, as an async function is.

## 3. Where a frame lies

JavaScript decides this. A generator is an object, and the collector frees it.

## 4. Await

- **Calling an async function** runs its body inside the call, up to its first `yield`.
- **`await`** is a `yield` of the task. `Task` then asks the task that it got for its outcome with `take(consumer)`.
- **The outcome is delivered once, in a microtask,** also if the task has ended before. That is the order of JavaScript itself, where an `await` always goes on in a later microtask. The specification does not say which of two tasks that are ready goes on first, and a program must not rely on it.
- So a chain of ended tasks does not grow the stack.

A task waits for any object with `take` and `close`, so a platform can provide its own tasks. If a task is closed, it closes the task it waits for, runs its own cleanup and releases a result that nobody received.

## 5. The loop of a thread

It is the event loop of the platform. The output has no queue of its own: `queueMicrotask` keeps the order, and timers and callbacks of a library come from the platform. When nothing is left to do, Node ends the program.

## 6. Closing

**Closing.** Closing is final: an error of a release or of a finalizer passes every handler around the suspension (part 0 of the specification, section 5). In JavaScript `return()` runs the `finally` blocks, and a `catch` further out would catch their errors. So a handler that such an error can reach begins with a test:

    let closing = false;
    try {
        try {
            closing = true;
            try { value = yield task; } catch (error) { closing = false; throw error; }
            closing = false;
        } finally {
            child.close();
        }
    } catch (error) {
        if (closing) throw error;
        …
    }

Only a handler needs the test that has a suspension in its `try` and between the two a finalizer or a release that can fail. Only these suspensions set the variable. A handler inside a finalizer has no suspension in its `try`, so it works as always. A `yield` of a sequence cannot fail and needs no `catch`.

A finalizer can leave to a loop outside of it. JavaScript then ends the closing as well, and the body goes on. The variable is set to false where control arrives: after the loop for a `break`, as the first part of the step for a `continue`. Only a finalizer counts that has a suspension in its `try`: a `break` out of another one, inside a finalizer that runs because of the closing, does not end the closing.

## 7. Sequences

- `next()` of the generator gives an item or the end. The loop over it is in [part 4](04-functions.md#9-loops-over-values).
- `yield*` is the same loop with a `yield` in it.
- Before the first step nothing has run, or only the first `yield` of [section 2](#2-the-frame), so `return()` releases the inputs.

## 8. Async sequences

The body is a generator. It yields a task to wait for it, and an `Item` to give an item. `startSequence(frame, release)` makes the object; `release` drops an item that nobody took. The states are `idle` (not started, or at an item), `running`, `waiting` for a task, and `ended`. One request can be open.

- `next()` opens the request and runs the body until it waits, gives an item or ends. It gives the sequence itself, which has `take(consumer)` like a task. So a step makes no object besides its item. A second `next()` while a request is open is `SequenceBusy`.
- The outcome is delivered in a microtask, once. So 100,000 items that are ready do not grow the stack.
- `close()` ends the waiting, releases an item that was not delivered, and runs the cleanup of the body. An open request gets the end. The body that waits for the item owns the sequence, and closing that body closes what it waits for, which is the sequence. This is the edge `closed` of `Advance`.
- For a native iterator the promise owns the result until it hands the step to the body. If the request ends before that, the promise converts and releases a late item. Once the body yields a converted item, the sequence owns it until delivery. Both paths have the same release function. An end marker needs no release.
- A call to `close()` from inside the running body takes effect at its next suspension or end. As in an ordinary close, the pending item is released before the body finishes. Even if that release fails, the runtime closes the child and runs the finalizers. A failure during this deferred close reaches the open request.
- Inputs of a body that has not started are released as for a `Sequence`: if there are any, the body begins with a `yield`, and the function calls `next()` of the generator once before `startSequence` gets it.

**For a caller in JavaScript,** `Symbol.asyncIterator` gives another object: its `next()` gives a `Promise` of `{ done, value }`, and its `return()` closes the sequence once. Both share the state of the table in part 15 of the specification, section 3, so `SequenceBusy` holds for both.

## 9. Results from other threads

A result of a library or of a native file arrives as a `Promise` or in a callback, on the thread of the program. `awaitPromise` makes a task of a promise, `promiseOf` a promise of a task, and `sequenceFrom` an async sequence of what `for await` takes ([part 6](06-libraries.md#values-of-a-native-file)). A result from a worker of the platform arrives as a message, so it is a callback as well.

## 10. Threads

Without `worker` in `tsonic.json` the program has one thread. An `Atomic` is a field, and a `Mutex` is an object with the value and the mark `held`. There is no fixed size requirement. The common rules for a payload still apply. A loan cannot escape into a mutex (ORIGIN02), and a value that has to be finished cannot be stored there (FINISH02). A `Shared<Mutex<T>>` is how several owners change one value: a cache, or a list of listeners. A lock never waits, because a guard does not live across an `await`.

With `worker` values can be posted to workers that load the same output. The program itself runs on the main thread as without `worker`: `Atomics.wait` works there on every version of Node that is supported, so it can wait for a lock like any other thread. The word of a lock holds `threadId + 1` of its owner, because the main thread has the id 0. What code outside of the program can have is then kept in shared memory, if it fits there: the count of a `Shared`, an `Atomic`, and a `Mutex` with a value of a fixed size. Everything else is as without `worker`. The table of the three ways is in [part 2](02-values.md#9-shared-weak-atomic-and-mutex).

**Posting.** A posted value is copied by the structured clone of the platform. A copy of shared memory is the same memory, so a posted `Mutex<int32>` is one mutex in both workers. A copy of an ordinary object is another object. Two threads would then each have a lock of their own without any message. So an object that code outside can have and that has to stay in its thread is marked with `markAsUncloneable` when it is made (`keepLocal`), and posting it, or anything that contains it, is a `DataCloneError` at that place. The mark is no field, and only output for a worker has it.

What may change its thread is decided by the shared compiler. A task stays on its thread.

## 11. An entry that waits

`start.mjs` calls `main`. If its signature says `Task<void>`, the module waits for `promiseOf(main, null)`, so its end and its error are those of the module. An error that nobody caught has the message and the place of the failure, and Node ends with the code 1. With `worker` the start is the same. The file is in [part 1](01-output.md#9-files-of-a-build).

## 12. Tests

1. `test/emit/control/suspension.test.mjs`, `test/runtime/async/waiting.test.mjs` and `test/runtime/async/async.test.mjs` close tasks, sequences and async sequences at each point where they wait. A direct runtime test takes the same request twice before delivery and again after delivery. Only the first receiver gets the item. Another test closes a generator whose cleanup tries to yield. The runtime reports the suspension and releases the pending item once. Native iterator tests cover cancellation before arrival, between conversion and delivery, and after delivery. Closing from a running step checks the order of item release and body cleanup, including a failing release.
2. `test/project/start.test.mjs` runs programs with each form of `main`.
3. `test/runtime/sharing/worker-locks.test.mjs` and `test/runtime/sharing/shared.test.mjs` use several threads. `test/runtime/sharing/mutex.test.mjs` has several owners of a list, a map and functions in one thread, with and without `worker`.
4. 100,000 items and tasks that are ready do not grow the stack.
