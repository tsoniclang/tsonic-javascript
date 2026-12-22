# What the JavaScript output costs

## Self-hosted compiler on 22 December 2026

The current compiler was measured on Linux x64 with Node 26.13.1. Each
row reports five fresh processes, alternating the order between rounds.
The frozen source includes 2,277,021 bytes across 235 modules. The
current source includes 2,270,587 bytes across 236 modules. Acquisition
and allocation profiling run separately. Check time includes input
construction. Total time starts after loading and includes emission,
manifest generation and file writes.

| Input and compiler | Load ms | Check ms | Emit ms | Total ms (range) | Check allocation GB | Peak RSS KiB | Output bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Frozen, historical TypeScript build | 124 | 2,642 | 1,638 | 4,305 (4,227–4,505) | 1.383 | 337,004 | 2,622,677 |
| Frozen, pinned compiler | 128 | 2,922 | 1,715 | 4,724 (4,624–5,370) | 4.010 | 400,144 | 2,622,677 |
| Frozen, current self-build | 122 | 2,755 | 1,686 | 4,511 (4,295–5,241) | 2.261 | 393,136 | 2,694,176 |
| Current, pinned compiler | 121 | 3,636 | 1,768 | 5,482 (4,772–6,203) | 4.130 | 406,720 | 2,612,172 |
| Current, current self-build | 122 | 2,834 | 1,749 | 4,803 (4,475–5,677) | 2.305 | 396,056 | 2,675,516 |

Each metric is a separate median. V8 cumulative allocation includes
short-lived objects. Peak RSS measures resident memory. On the frozen
project, the self-build used 43.6% fewer check bytes than the pin.
It still allocated 63.5% more than the historical TypeScript build.
On the changed source, the self-build checked 4,065 entries and used
44.2% fewer check bytes than the pin on those inputs.

In this table, “pinned compiler” means the historical bootstrap used
before the npm switch. The 0.2.0 package was built by that older emitter.
It already applies constant sharing when generating applications or
rebuilding itself. Source builds using [0.2.0 as their starting compiler](../../README.md#current-self-hosted-build)
now contain the shared constants from the first generation.

### Isolated change

Allocation samples pointed to repeated constant arguments to scalar
field tests. The [eligibility rule](../../src/constants.ts) requires
readonly data and a predicate that cannot return the argument or pass it
to a provider. With the same intermediate source on both sides of that
single representation change, five alternating pairs reduced median
check allocations from 4.047 to 2.272 GB. Median total times were 5.905
and 6.018 seconds, with overlapping ranges. The allocation result is
clearer than the timing result. The current compiler emits 63,344 more
bytes for its own sources than the pin.

### Direct public reads

The reader ran independently of the test view adapter. The old path
called the public JS methods. The new path called the emitted Tsonic
reader functions directly. Both reproduced the same ordered observations.
Each fresh process warmed the graph before timing seven batches. The
table gives the median across five paired process medians.

| Work | Historical ms | Current ms | Historical bytes | Current bytes |
| --- | ---: | ---: | ---: | ---: |
| Full scan, alternating traversal order | 0.3198 | 0.3062 | 700,868 | 748,113 |
| 4,097 bodies and 16,388 use lookups | 7.641 | 7.706 | 24,517,156 | 25,809,814 |

Validation now returns the successful numeric position directly. Reader
allocation overhead fell from 22.4% and 23.6% to 6.7% and 5.3%.
Temporary records for private reads, ranges and program-specific
credentials remain. Both allocation results exceed the 5% target.
Both time comparisons stayed within 5%.

### Generated code

The final run of the 14 operations ranged from 1.00× to 2.43× the
handwritten controls. The slowest was a mutable field location.
The earlier measurements below use the historical sources.

## Historical baseline

On 22 December 2026, fourteen loops took **0.68× to 2.39×** the time of
their handwritten controls. The emitted compiler rebuilt itself in **4.39 s**
at the median of three fresh processes. Checking the compiler alone consumed
about three times the cumulative V8 allocation of the seed. These results
describe the inputs and runtime below. They give no guarantee for other
programs, hardware or engines.

## Reproduce the comparison

Use the [replay guide](../replay/README.md) to create `work`, record the
projects and verify their output against the original driver. From the
target checkout, in the same shell, run the following commands.

```sh
node test/cost/run.mjs "$work/targets" "$work/next-target"
node test/cost/compiler.mjs --package .temp/input
node test/cost/compiler.mjs .temp/first .temp/input
```

The [test](../cost.test.mjs) checks observable behavior. The
[runner](run.mjs) times the already emitted libraries. To time a compiler
in the [clean directory](../../README.md#clean-rebuild), include
`test/cost/compiler.mjs` and `test/replay/projects.mjs` there and use
`node test/cost/compiler.mjs emitted input`.

The measured pair used [frontend `6d8543d72`](https://github.com/tsoniclang/tsonic/tree/6d8543d7278b5901400040101dc6cdf2eec25a52) and
[target `ef5b8df`](https://github.com/tsoniclang/tsonic-javascript/tree/ef5b8df65345deaf6440e1c672035b8addc502e4) on Linux x64, AMD Ryzen 9 5900X,
Node 26.13.1 and V8 14.6.202.34-node.40.

## Repeated work

[The measurement worker](measure.mjs) loads the [handwritten JS](control.mjs)
and each library on the same thread. Each side runs at lengths 0, 1, 9,
111 and the full length, followed by 12 full warm-up calls. The worker
compares results there and checksums in each of 11 timed pairs, alternating
which side goes first. Dispatch uses both implementations in warm-up and
timed batches. Each row shows milliseconds per batch as median [min–max],
the ratio of the medians and median allocated bytes per batch.

- [Ordinary operations](loops.ts) through `cleanup` use 32 calls of 262,144 iterations.
- [Ownership](shared.ts) and [synchronization](worker.ts) use 6 calls of 32,768 iterations. The worker profile here measures uncontended operations. The [race](../shared.test.mjs) and [mutex](../worker-locks.test.mjs) tests cover coordination separately.

| Operation | Emitted ms | Handwritten ms | Ratio | Emitted B | Handwritten B |
| --- | ---: | ---: | ---: | ---: | ---: |
| `scalar` | 2.91 [2.88–2.96] | 2.01 [2.00–2.55] | 1.45× | 64,136 | 67,608 |
| `guarded` | 10.76 [10.63–10.86] | 7.17 [7.06–7.51] | 1.50× | 18,272 | 21,744 |
| `indexed` | 10.82 [10.76–10.97] | 9.06 [8.98–9.14] | 1.19× | 20,352 | 17,040 |
| `location` | 5.35 [5.27–5.44] | 2.24 [2.20–2.25] | 2.39× | 163,104 | 164,640 |
| `specialized` | 2.89 [2.86–3.00] | 2.21 [2.20–2.32] | 1.30× | 88,048 | 90,352 |
| `dispatch` | 8.06 [7.96–11.68] | 4.03 [3.96–4.12] | 2.00× | 113,424 | 115,808 |
| `closure` | 2.91 [2.86–3.02] | 2.24 [2.20–2.33] | 1.30× | 50,864 | 74,784 |
| `cleanup` | 8.87 [8.79–9.00] | 5.76 [5.74–5.83] | 1.54× | 47,976 | 49,512 |
| `retain` | 2.73 [2.68–2.77] | 4.03 [3.95–4.17] | 0.68× | 7,966,920 | 15,824,584 |
| `upgrade` | 4.59 [4.49–4.69] | 2.65 [2.60–2.70] | 1.73× | 15,860,936 | 7,936,848 |
| `workerRetain` | 5.81 [5.80–5.84] | 5.22 [5.21–5.27] | 1.11× | 9,613,480 | 9,526,760 |
| `workerUpgrade` | 8.56 [8.47–8.93] | 7.99 [7.60–8.82] | 1.07× | 22,143,576 | 22,097,944 |
| `atomic` | 2.63 [2.63–2.65] | 2.63 [2.62–2.65] | 1.00× | 67,824 | 70,048 |
| `locked` | 9.18 [9.12–9.21] | 8.07 [8.03–8.11] | 1.14× | 60,312 | 63,064 |

V8's `total_allocated_bytes` measures cumulative allocation in the isolate,
including measurement overhead. It excludes native buffers and cannot tell
how much remains live. Small deltas vary between batches. The local
`upgrade` (1.73×) path shows about 8 MB more per batch than the control, while
`retain` shows the reverse. Both use BigInt updates. Generated upgrade
checks for zero, increments the same handle and releases a nullable result
in `finally`. The control releases the known live handle directly. Worker retain and upgrade use a shared 64-bit count.

## Loading and code size

Each time below is one dynamic import on the measurement worker, before
warm-up. The sizes are the ESM files on disk. The control contains all
four groups in one file. Generated libraries can repeat private helpers.

| Library | Bytes | Load ms |
| --- | ---: | ---: |
| `control` | 4,950 | 0.404 |
| `loops.ts/node` | 3,774 | 0.314 |
| `shared.ts/node` | 1,612 | 0.395 |
| `shared.ts/worker` | 1,942 | 0.451 |
| `worker.ts/worker` | 2,375 | 0.457 |

## What the loops execute

- `scalar` (1.45×) wraps the increment to unsigned 32 bits and converts each index to a signed operand. The control only wraps the sum.
- `guarded` (1.50×) passes the operation and source coordinates through the conversion and addition checks. The helper normalizes zero. Only a failure allocates a fault. `indexed` (1.19×) evaluates the receiver once and checks bounds before the read.
- `location` passes the existing counter to `bump` and updates its field directly. Both sides call a helper. The generated loop (2.39×) also wraps the unsigned increment and converts the argument to signed 32 bits. These timings do not isolate the cost of each instruction. There is no proxy or copy-back. `cleanup` keeps the release in `finally`, including on `continue`.
- `specialized` calls a concrete function. `dispatch` (2.00×) selects an interface supplier and calls its method with the payload. A comparison with alternating suppliers measured 34.44 ms with per-instance method fields and 8.47 ms with a shared prototype. The final output uses one method table per supply in the module. A source field named `__proto__` still uses a computed key to keep it an ordinary field.

## Compiler work

All four compiler trees matched byte for byte. The seed took 4.54 s for
one check and emission. The next three processes took 4.87, 4.34 and
4.39 s, including startup and file output. Their peak resident sizes were
400,700, 413,712 and 399,292 KiB, against 338,340 KiB for the seed.
The median time ratio was 0.97×. One seed sample limits the comparison.

The separate [compiler probe](compiler.mjs) checks the 235-module project
once per process. It then converts the named function `pass` to the type
`Forward` in independent bodies carrying a borrowed view. It verifies each
project and entry count, discards three warm-up runs per size and records
five samples.

| Compiler | Load ms | Check ms | Check allocated B | Conversions | Check ms [min–max] | Median allocated B |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Seed | 149.88 | 2810.31 | 1,357,540,992 | 256 | 10.21 [9.83–13.16] | 10,160,216 |
| Seed | — | — | — | 2,048 | 78.86 [75.58–97.96] | 64,735,312 |
| Rebuilt | 110.99 | 2643.72 | 4,096,324,392 | 256 | 11.69 [11.53–27.84] | 22,160,288 |
| Rebuilt | — | — | — | 2,048 | 73.37 [70.49–75.08] | 115,511,096 |

The rebuilt compiler allocated 4.10 GB during the combined check against
1.36 GB for the seed, about three times as much at similar speed. The totals alone cannot attribute it to a
specific operation. The frontend now stores checked identities on their
receivers and avoids creating public read views for internal validation.
The target emits constant object keys directly where safe. These changes
removed a global lookup and repeated computed-key work in the compiler.
