# Cost of the output

Two things are measured: small loops against the same loops written by hand in JavaScript, and the compiler on its own source against the released compiler 0.2.0. The numbers describe these programs on one machine. Other programs, processors and versions of Node give other numbers.

Machine: Linux x64, AMD Ryzen 9 5900X, Node 26.13.1 with V8 14.6.202.34-node.40, 24 December 2026. Other programs used the machine at the same time: the load was between 3 and 5, with 24 hardware threads. The quotients say more than the times. With a load of 35 the quotient of `location` was 1.62, and that of `dispatch` 2.37.

## Comparing output with handwritten JavaScript

Use the [current procedure](../../docs/design/lld/08-tests.md#time-against-javascript-written-by-hand)
for new comparisons. Check the answers and divide the fastest of 15 measured
times for the output by the fastest of 15 for the handwritten function.
The tables below retain the sampling method used for the original measurements.

## Repeating the earlier measurements

Build this repository and the frontend beside it, as the [README](../../README.md) says. Then, in this repository:

```sh
node test/cost/run.mjs dist/start.mjs
```

This compiles the loops and measures them. To measure the compiler, unpack the package `@tsonic/javascript` 0.2.0 into a folder, here `.temp/released`, and [rebuild the compiler](../../docs/rebuild.md) with itself into `.temp/first`:

```sh
node test/cost/compiler.mjs .temp/released .temp/first
```

A third argument is the number of rounds; without it there are nine. [cost.test.mjs](cost.test.mjs) checks loop results and times the async chains separately.

## Loops

[measure.mjs](measure.mjs) loads the output and the [handwritten functions](control.mjs) in one worker thread. It compares their results for the lengths 0, 1, 9, 111 and the full length and calls each twelve times before the measurement. The recorded run used eleven pairs of samples and alternated which side went first. A sample is 32 calls with 262,144 steps for the first twelve loops, and 6 calls with 32,768 steps for the others. The table has the median of the eleven samples of one run, the smallest and the largest, and the median of the bytes that V8 allocated during a sample.

| Loop | Output, ms | By hand, ms | Quotient | Output, bytes | By hand, bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| `scalar` | 2.90 [2.89–2.91] | 2.01 [2.00–2.01] | 1.45× | 44,360 | 47,832 |
| `guarded` | 4.66 [4.65–4.72] | 3.34 [3.32–3.39] | 1.40× | 35,520 | 38,992 |
| `indexed` | 4.02 [4.00–4.13] | 3.43 [3.40–3.48] | 1.17× | 194,512 | 191,200 |
| `location` | 5.36 [5.35–5.45] | 2.23 [2.22–3.87] | 2.40× | 144,304 | 145,840 |
| `specialized` | 2.89 [2.87–2.91] | 2.22 [2.21–2.24] | 1.30× | 70,816 | 73,120 |
| `dispatch` | 7.99 [7.97–8.02] | 3.99 [3.96–4.01] | 2.01× | 116,200 | 123,256 |
| `closure` | 2.89 [2.87–2.91] | 2.23 [2.20–2.30] | 1.29× | 60,616 | 70,232 |
| `cleanup` | 7.09 [7.07–7.14] | 6.21 [6.16–6.27] | 1.14× | 66,816 | 68,352 |
| `counted` | 53.53 [53.19–54.09] | 68.06 [67.50–69.97] | 0.79× | 337,656 | 229,232 |
| `walked` | 19.63 [19.44–20.14] | 39.00 [38.25–49.55] | 0.50× | 5,615,968 | 537,227,320 |
| `thinned` | 29.49 [29.28–33.51] | 42.21 [41.27–44.68] | 0.70× | 24,709,928 | 549,499,032 |
| `collected` | 32.96 [32.69–33.19] | 30.46 [30.29–30.70] | 1.08× | 1,518,192 | 1,551,456 |
| `retain` | 0.30 [0.30–0.40] | 0.10 [0.09–0.13] | 2.94× | 167,856 | 168,880 |
| `upgrade` | 0.48 [0.44–0.83] | 0.09 [0.09–0.12] | 5.46× | 123,656 | 124,680 |
| `workerRetain` | 6.92 [5.66–8.81] | 5.90 [5.31–8.37] | 1.17× | 9,568,592 | 9,556,976 |
| `workerUpgrade` | 8.69 [8.51–11.27] | 8.30 [7.99–9.04] | 1.05× | 22,145,184 | 22,128,024 |
| `atomic` | 2.87 [2.75–5.11] | 2.87 [2.75–3.74] | 1.00× | 138,992 | 141,216 |
| `locked` | 9.54 [9.15–13.91] | 8.75 [8.56–9.46] | 1.09× | 184,456 | 187,208 |

The last six rows were measured again after an `Atomic` of one thread became an ordinary field. One round of `retain` takes 1.5 ns and one of `upgrade` 2.5 ns, and by hand 0.5 ns: the engine sees that the count goes up and down in one function and leaves both out. In the output the count is changed by functions of the runtime, and the handle passes through a variable that can be `null`.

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
| `counted` | asks whether a key is there, finds its entry and changes the number in it | reads the number and stores the new one with the key |
| `walked` | goes through 64 entries with one cursor | goes through 64 pairs, each a new array |
| `thinned` | the same after 4096 entries were added and all but 64 of them removed | the same with a `Map` |
| `collected` | calls `include`, which asks for the key and adds it | the same in place |
| `locked` | takes the lock, moves the value to the guard, and stores it before the lock is free | changes the value in shared memory while it has the lock |

The locks and shared counts are measured without another thread that wants them. [worker-locks.test.mjs](../runtime/sharing/worker-locks.test.mjs) and [shared.test.mjs](../runtime/sharing/shared.test.mjs) test them with several threads, not their time.

## The compiler on its own source

Both compilers check and emit two projects: the frontend alone, and the frontend with this repository. The numbers come from the comparison of the frontend, which compiles each project three times in a process of its own and takes the smallest time. The table adds both projects. The new compiler is the one that was written by itself.

```sh
cd ../tsonic
node test/comparisons/run.mjs compare RELEASED CURRENT compilers/frontend compilers/backend
```

`RELEASED` is the folder of the package 0.2.0, and `CURRENT` a copy of this repository whose `dist/compiler` holds the rebuilt compiler.

| | 0.2.0 | This compiler | Quotient |
| --- | ---: | ---: | ---: |
| Check, ms | 9,902 | 11,548 | 1.17× |
| Emission, ms | 7,993 | 3,910 | 0.49× |
| Output, bytes | 6,432,119 | 5,450,818 | 0.85× |

The times vary with the load. Two runs on the same day with the revision before gave 1.66× and 1.67× for the check and 0.65× for the emission. In the first of them, 0.2.0 had written the new compiler.

[compiler.mjs](compiler.mjs) measures the larger project in a more careful way: each sample is a new process, the two compilers take turns, and it prints the median and the range for the check, the emission, the whole process and the peak memory. It has no table here yet.

## Maps

0.2.0 has no maps, so these loops are in [maps.ts](maps.ts) and have no recorded case. `counted` is faster than the control because a change of a number finds its key once. `walked` makes one cursor for a loop. The control makes an array for each entry, which is what `for (const [key, value] of map)` does. An entry of a map is an object, so a map that only grows needs more memory than a `Map` with bare numbers. That is not measured here.

## A long chain

[chain](chain) is a package that builds chains of nodes and releases them. Each node has a release of its own. `call.mjs` prints for each length how long the release takes for a node, against two forms written by hand. It also closes a chain of tasks.

```sh
cd test/cost/chain
node ../../../dist/start.mjs build
node call.mjs 1000 100000 1000000
```

The results are in the [measurements](../../docs/design/measurements.md#2-results), J15 to J17.

## Known costs

- **A call through an interface.** `dispatch` takes twice as long as methods of two classes written by hand. The call passes the object inside the interface value as an input. With eight classes at one call, a call takes about 23 ns; with four it takes 4. The likely reason is that V8 no longer inlines the functions. Classes written by hand lose the same there ([functions](../../docs/design/lld/04-functions.md#7-interface-values)).
- **Unsigned counters.** An increment of a `uint32` wraps with `>>> 0`, and a conversion to `int32` is `| 0`. `scalar` and `location` do both in each step and take 1.45 and 2.4 times as long as the control. `guarded` also tests a conversion that the control leaves out, and takes 1.4 times as long. The measurement does not separate the two operations.
- **The check of the compiler** takes longer than in 0.2.0, as the table shows.
- **Memory of the compiler.** One sample of `compiler.mjs` with the revision before had a peak of 856 MB, and 428 MB for 0.2.0.
