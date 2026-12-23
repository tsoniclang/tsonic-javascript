# Cost of the output

Two things are measured: small loops against the same loops written by hand in JavaScript, and the compiler on its own source against the released compiler 0.2.0. The numbers describe these programs on one machine. Other programs, processors and versions of Node give other numbers.

Machine: Linux x64, AMD Ryzen 9 5900X, Node 26.13.1 with V8 14.6.202.34-node.40, 23 December 2026. Other programs used the machine at the same time: the load was between 33 and 37, with 24 hardware threads. So the absolute times are longer than on an idle machine, and the quotients say more than the times.

## How to repeat it

Build this repository and the frontend beside it, as the [README](../../README.md) says. Then, in this repository:

```sh
node test/cost/run.mjs dist/driver.js
```

This compiles the loops, runs the scripts of their [recorded cases](../replay/README.md) and measures them. To measure the compiler, unpack the package `@tsonic/javascript` 0.2.0 into a folder, here `.temp/released`, and [rebuild the compiler](../../docs/rebuild.md) with itself into `.temp/first`:

```sh
node test/cost/compiler.mjs .temp/released .temp/first
```

A third argument is the number of rounds; without it there are nine. [cost.test.mjs](../cost.test.mjs) checks the results of the loops, not their times.

## Loops

[measure.mjs](measure.mjs) loads the output and the [handwritten functions](control.mjs) in one worker thread. It compares their results for the lengths 0, 1, 9, 111 and the full length and calls each twelve times before the measurement. Then it takes eleven pairs of samples and changes which side goes first. A sample is 32 calls with 262,144 steps for the first eight loops, and 6 calls with 32,768 steps for the others. The table has the median of the eleven samples of one run, the smallest and the largest, and the median of the bytes that V8 allocated during a sample.

| Loop | Output, ms | By hand, ms | Quotient | Output, bytes | By hand, bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| `scalar` | 5.12 [4.14–5.52] | 3.56 [3.01–4.01] | 1.44× | 46,800 | 50,272 |
| `guarded` | 8.30 [7.30–11.35] | 5.29 [4.40–6.94] | 1.57× | 32,368 | 33,904 |
| `indexed` | 8.54 [7.96–11.51] | 6.69 [6.39–6.90] | 1.28× | 190,528 | 193,840 |
| `location` | 7.45 [6.89–8.83] | 4.58 [3.87–4.83] | 1.62× | 147,056 | 148,592 |
| `specialized` | 5.80 [5.37–6.54] | 4.79 [4.49–5.08] | 1.21× | 73,632 | 75,936 |
| `dispatch` | 23.38 [20.01–28.82] | 9.89 [9.31–14.69] | 2.37× | 149,512 | 145,080 |
| `closure` | 5.04 [3.53–5.53] | 4.50 [3.96–7.93] | 1.12× | 60,472 | 65,080 |
| `cleanup` | 18.89 [16.53–23.00] | 17.42 [12.98–23.90] | 1.08× | 20,064 | 18,376 |
| `retain` | 4.09 [3.77–4.35] | 3.37 [3.12–3.50] | 1.21× | 122,808 | 125,544 |
| `upgrade` | 3.99 [3.19–4.14] | 3.78 [2.30–3.92] | 1.06× | 32,848 | 39,232 |
| `workerRetain` | 13.34 [11.07–14.04] | 12.37 [7.71–14.48] | 1.08× | 9,511,736 | 9,570,560 |
| `workerUpgrade` | 20.04 [15.96–24.48] | 17.98 [16.08–23.12] | 1.11× | 22,114,280 | 22,158,528 |
| `atomic` | 5.93 [5.54–7.65] | 6.32 [5.00–10.96] | 0.94× | 227,000 | 229,224 |
| `locked` | 19.38 [17.51–22.19] | 17.05 [14.36–21.87] | 1.14× | 31,728 | 38,048 |

The bytes contain what the measurement itself allocates. Differences of some thousand bytes have no meaning.

### What the loops execute

| Loop | Output | By hand |
| --- | --- | --- |
| `scalar` | adds `i \| 0` to a sum and wraps it; `i` is a `uint32`, so its increment wraps as well | wraps only the sum |
| `guarded` | tests that `i & 7` fits in an `int32`, and then the sum | tests the sum |
| `indexed` | tests the index against the length 8 and reads | the same |
| `location` | calls `bump(counter, i \| 0)`, which changes the field of the object | the same call |
| `specialized` | calls a function with the object as its first input | calls a method |
| `dispatch` | calls through an interface; two classes reach the call in turn | calls the methods of two classes |
| `closure` | calls an arrow that captures a number | the same |
| `cleanup` | makes an object, and calls its release at both ends of the body | counts in `finally` |
| `retain` | counts an owner, reads an atomic value and gives the owner away | the same, with `finally` |
| `upgrade` | makes an owner from a weak handle, reads, and gives it away if there was one | the same, with `finally` |
| `workerRetain`, `workerUpgrade` | the same with a count in shared memory, which is a 64-bit `BigInt` | the same |
| `atomic` | loads and stores with `Atomics` | the same |
| `locked` | takes the lock, moves the value to the guard, and stores it before the lock is free | changes the value in shared memory while it has the lock |

The locks and shared counts are measured without another thread that wants them. [worker-locks.test.mjs](../worker-locks.test.mjs) and [shared.test.mjs](../shared.test.mjs) test them with several threads, not their time.

## The compiler on its own source

Both compilers check and emit two projects: the frontend alone, and the frontend with this repository. The numbers come from the comparison of the frontend, which compiles each project three times in a process of its own and takes the smallest time. The table adds both projects. The new compiler is the one that was written by itself.

```sh
cd ../tsonic
node test/projects/run.mjs compare RELEASED CURRENT compilers/frontend compilers/backend
```

`RELEASED` is the folder of the package 0.2.0, and `CURRENT` a copy of this repository whose `dist/compiler` holds the rebuilt compiler.

| | 0.2.0 | This compiler | Quotient |
| --- | ---: | ---: | ---: |
| Check, ms | 9,902 | 11,548 | 1.17× |
| Emission, ms | 7,993 | 3,910 | 0.49× |
| Output, bytes | 6,432,119 | 5,450,818 | 0.85× |

The times vary with the load. Two runs on the same day with the revision before gave 1.66× and 1.67× for the check and 0.65× for the emission. In the first of them, 0.2.0 had written the new compiler.

[compiler.mjs](compiler.mjs) measures the larger project in a more careful way: each sample is a new process, the two compilers take turns, and it prints the median and the range for the check, the emission, the whole process and the peak memory. It has no table here yet.

## Known costs

- **A call through an interface.** `dispatch` takes 2.37 times as long as methods of two classes written by hand. The call passes the object inside the interface value as an input. With eight classes at one call, a call takes about 23 ns; with four it takes 4. The likely reason is that V8 no longer inlines the functions. Classes written by hand lose the same there ([layout](../../docs/design/layout-and-emit.md)).
- **Unsigned counters.** An increment of a `uint32` wraps with `>>> 0`, and a conversion to `int32` is `| 0`. `scalar` and `location` do both in each step and take 1.44 and 1.62 times as long as the control. `guarded` also tests a conversion that the control leaves out, and takes 1.57 times as long. The measurement does not separate the two operations.
- **The check of the compiler** takes longer than in 0.2.0, as the table shows.
- **Memory of the compiler.** One sample of `compiler.mjs` with the revision before had a peak of 856 MB, and 428 MB for 0.2.0.
