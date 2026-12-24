# Measurements

What was measured with JavaScript. The other parts refer to the ids.

## 1. How it was measured

- **Version:** Node 26.13.1.
- **Computer:** Linux x64, AMD Ryzen 9 5900X. Other work ran on it at the same time, so small differences mean nothing.
- **J1 to J12** are small programs in JavaScript, written by hand in the planned form. J1, J2 and J4 ran in a process of their own for each case, and the middle one of three runs counts. **These programs were not kept.** Their numbers were reasons for a form, and nobody can repeat them exactly. Where a decision depends on one again, it is measured again with a program in `test/cost`.
- **J13 to J15** can be repeated. Their programs are in [test/cost](../../test/cost/README.md).

## 2. Results

| Id | What | Result | Program |
| --- | --- | --- | --- |
| J1 | ordinary and typed arrays | small typed arrays take 30 to 100 times as long to make; large ones are close to each other. The table is in [part 2](lld/02-values.md#5-fixed-arrays). | not kept |
| J2 | a function that gets two kinds of storage | 1.0 ms, with one kind 0.5 to 0.6 ms | not kept |
| J3 | a slice as an input, 200,000 calls with 16 elements | three inputs 1.4 ms, an object 1.6 ms, a copy of the part 4.3 ms, `subarray` 5.4 ms | not kept |
| J4 | the loop over a text of 80,000 units | a cursor 0.2 ms, the iterator of JavaScript 0.9 ms | not kept |
| J5 | a walk through a text | one object for each step 0.3 ms, plain numbers 0.2 ms | not kept |
| J6 | 200,000 parts of a text | `join` and `+=` take the same time | not kept |
| J7 | numbers and texts | `String(x)` 100 ns, a `float32` as text 230 ns, reading a `float32` 125 ns, `Number(text)` 45 ns; order by characters 27 ns for 10 characters, `<` 12 ns | not kept |
| J8 | maps | counting 200,000 words: an object for each entry 3.9 ms, `get` and `set` 4.4 ms. A loop over 2,000 entries that are left of 200,000: 0.01 ms. | not kept |
| J9 | tables of interface values | A literal with `__proto__` takes about ten times as long to create. A table in a field makes a call that sees two to four classes two to four times slower. With eight classes it is faster by a factor of 2.5. | not kept |
| J10 | checks | in place 2.15 ns a round, helper functions in the module 3.18, imported 3.63 | not kept |
| J11 | releases after an error, two owners | 6.1 to 10.1 ns for five forms, close to the noise | not kept |
| J12 | nested closures | 512 inside each other take about 70 % of the default stack | not kept |
| J13 | loops against the same by hand | 0.50 to 2.40 times. The largest is `location`, a call that changes a field through a loan; `dispatch`, a call through an interface, has 2.01. | `test/cost/run.mjs`; the table is in its README |
| J14 | the compiler on its own source, against 0.2.0 | check 1.17 times, emission 0.49 times, output 0.85 times | the README of `test/cost` |
| J15 | the release of a chain of nodes, each with a release of its own | 1,000 and 5,000 nodes are released. 8,000, 10,000, 20,000, 100,000 and 1,000,000 in a new process end with a `RangeError`, and none is released. After six chains of 1,000 in the same process the engine has compiled the functions: 20,000 and 50,000 are released, 100,000 are not. | `test/cost/chain`: `tsonic-js build` there, then `node call.mjs 1000 100000` |
| J16 | the same with a loop and a list of pending work, written by hand | a call for each node 5 to 14 ns; the loop 17 to 28 ns, and 8 to 17 ns with the other parts released in place; 1,000,000 nodes in 57 ms | with the code, in `test/cost/chain` |
| J17 | closing a chain of tasks in which each one waits for the next | 10,000 are closed. Of 100,000 the outer 11,384 are closed, then a `RangeError` arrives. | with the code, in `test/cost/chain` |
| J18 | source maps on Node 22.18.0, 24.24.0 and 26.13.1 | the table in [part 9](lld/09-source-maps.md#5-cost) | with the code, in `test/cost/maps` |
| J19 | the package built by our compiler and not by 0.2.0 | the build 15.4 s and not 22.6; a check of 645 modules 10.7 to 11.1 s and 8.9 GB allocated, and not 13.1 to 14.0 s and 21.5 GB | `npm run build`, `test/cost/README.md` |

## 3. Not measured

- Arrays that are kept: `int64` over the full width, rounding of `float32`, the largest memory and the time of the collector.
- The memory of a large map, whose entries are objects.
- The memory of the pending work in a release of a wide value, such as a list of chains.
- Other engines than that of Node, and other processors.
