# Low-level design: comparison with the released compiler

The released compiler 0.2.0 is the reference for what the new one does with a whole program. What it did is recorded once in the corpus. Any compiler can then be compared with the record. The comparison knows a compiler only as the path of its command, so nothing depends on the functions of the API.

The tests in `test/*.test.mjs` describe the new compiler. They do not know that another one existed.

## Files

    test/
      replay.test.mjs         tests of the comparison itself
      replay/
        README.md             how to use the command
        run.mjs               the command: compare or record
        cases.mjs             reading and writing the corpus
        command.mjs           one process with a time limit, and one run of a compiler
        outcome.mjs           what a compiler does with a case
        difference.mjs        two outcomes compared, and the differences that are intended
        intended.mjs          the rows of intended differences
        corpus/               one folder for each group, one file for each case
      support/
        project.mjs           a program for a test: write, compile, run
        calls.mjs             how often a function of the output was called
        foreign.mjs           a program with external functions and the module behind them
        magnitude.c           a native function for one of those
        recorder.mjs          the program of F03 and its provider
        trace.mjs             a program that notes events

`cases` and `command` import nothing of the others. `outcome` uses `command`, and `run` uses all of them. `test/cost/run.mjs` compiles the programs that it measures with `cases` and `outcome`.

## A case

A file is `corpus/<group>/<name>.json`. The group is the test file that the program comes from. The name is taken from the title of the test, with a number if the test compiles several programs.

| Field | Content |
| --- | --- |
| `arguments` | the arguments of the command, without the `node` and the driver before them. The output folder is always `out`. |
| `files` | the files by their name: sources, `contracts.json`, `providers.json`, the module behind external functions, and the scripts that use the output. The value is a text, or `{ "base64": … }` for a file that is not UTF-8. |
| `runs` | rows `{ arguments, environment }`: what to run with Node in the folder after the output was written |
| `recorded` | the outcome with 0.2.0 |

A script imports the output, calls it and tests the results. `./out/@entry` in a script stands for the module of the first entry in the manifest, because a compiler is free to name the output modules. A script that only loads every module names them by number. A test that fails is a run that fails, so the empty output and the status 0 of most runs contain what the script has tested.

The programs are those of the whole-program tests, and those contain every file of `examples`. Two differences between a test and its case:
- The provider for the C function `abs` is written in JavaScript in the corpus. The provider is not what is compared, and a case then needs no C compiler.
- A script that passes a loan to `amplify`, `mix` or `addTrack` reads its convention from the manifest. 0.2.0 has a convention `Cell` there.

Three groups are written for the comparison, because no test had such a program:
- `closing`: a finalizer that fails while a sequence or a task is closed;
- `language`: the intended differences of the frontend that a source file can show;
- `limits`: programs that reach a limit of the frontend.

## An outcome

`outcome(case, driver)` writes the files into a new folder, runs `node driver arguments`, and then the runs, one after the other.

| `result` | When | Further fields |
| --- | --- | --- |
| `accepted` | status 0 | `manifest`, `runs` |
| `refused` | status 1, and every line of the error output is a diagnostic or belongs to one | `diagnostics` |
| `limited` | status 1, and the error output begins with a limit of the frontend that is exceeded | `dimension` |
| `failed` | everything else: another status, a signal, the time limit, or a text that is not a diagnostic | `error` |

- `manifest` is the content of `manifest.json`. The modules of its entries are numbered in the order in which the entries name them.
- A row of `runs` is `{ status, output, error }`. `error` is the first line of the error output that names an error, or null. The other lines contain paths and positions in the output, which are not compared.
- A row of `diagnostics` is `{ code, place }` in the order of the command. `place` is `path:line:column` for a diagnostic of the frontend, `path@offset` for one of the emission, or null. The explanation is not part of it, because its wording is free. Related places are not part of it either.

- `dimension` is what the limit counts, for example `evaluationFrames`. The numbers and the exact place are not part of an outcome: the new compiler counts events of the language and has other numbers ([section 11 of the high-level design](https://github.com/tsoniclang/tsonic/blob/main/spec/current/HLD.md)).

The text of the output modules is never read. A compiler that ends with a stack trace is `failed`, so it cannot be mistaken for one that refuses the program.

## Differences

Both outcomes are JSON values. `differences(recorded, found)` walks through both and returns rows `{ at, recorded, found }`, where `at` is a path such as `diagnostics.0.code` and a part that is missing is null. There is one exception: a recorded convention `Cell` stands for a loan with an address or without one, and is equal to `Location` and to `Direct`.

An intended difference is in one of two lists: section 8 of [output.md](output.md), or section 11 of `spec/current/HLD.md` in tsonic. A row `{ name, reason, expected }` belongs to one case:
- `name` is the case;
- `reason` is `{ document, entry }`: the document and the entry of its list. The entry is the number in `output.md` and the first words in `HLD.md`, whose list has no numbers;
- `expected` makes the complete outcome that the new compiler must have from the recorded one.

So a second, unintended difference in the same case is reported, and so is a row whose case does what was recorded. A row for a case that does not exist is an error.

Of the list in `HLD.md` three entries have a case: the errors of ownership after a type error, the generic requirement that becomes nullable, and the arm that is moved out of a union. The others cannot be seen with a source file and the command: they are about references and inputs that a caller of the API makes.

## The command

    node test/replay/run.mjs compare DRIVER [CASE ...]
    node test/replay/run.mjs record DRIVER [CASE ...]

`compare` prints the differences of each case and a count, and ends with status 1 if there is one. Without the name of a case or a group it takes all. For `DRIVER` it accepts the path of a file. `record` writes the outcomes into the corpus. It is used with 0.2.0 only, and again only if a case is added.

Rows apply to the new compiler. To compare 0.2.0 with its own record, `--exact` as the first option ignores them.

Cases are independent, and up to four run at the same time. The folders are created below `.temp` and stay there, so a difference can be examined.

## Tests

`test/replay.test.mjs` uses a small command in place of a compiler. The source says what it does, so each form of an outcome has a test: accepted, refused with each form of a place, limited, a stack trace, and an end by a signal. The other tests change a copy of recorded data in every part (result, code, place, order, manifest, output of a run) and expect exactly this difference, and they check the rules for rows. One test reads the whole corpus: each case is complete, each file of `examples` occurs in one, each row has its case, and each number of `output.md` in a row exists there.

The comparison of 0.2.0 with its record takes about 15 seconds with four at a time. It is done when the corpus changes, not with the tests, because the tests do not download a compiler.

## Tests of whole programs

Some of the older tests looked for the text of helper functions. This lists the rule behind each, and how it is tested now.

| Test | Looked for | Rule | Now |
| --- | --- | --- | --- |
| cost, all controls | no `Proxy`, `Reflect`, `checkSource`, `TypeRef`, `originParameter` | generated code does not look at types while it runs | the same, in every file of the output |
| cost, loops | `$index(`, `$OverflowInt32(` | the programs that are measured contain the checks, so the measurement includes them | `bounds(` and `overflow(` in the module |
| cost, shared | `BigUint64Array`, `Atomics.compareExchange` only for a worker | owners on one thread do not pay for shared memory | the runtime files: `shared.mjs` for the main thread, `shared-worker.mjs` for a worker |
| cost, worker | `Atomics.wait`, `Atomics.notify` | the measurement uses the real lock and the real atomic | the runtime files `atomic.mjs` and `mutex.mjs` |
| cost, literal names | `"code": 42`, and not `["code"]:` | a computed name in an object literal is slow, so only `__proto__` has one | no `["code"]`, and one `["__proto__"]` at least |
| cost, private constants | one `$constant1 = ` | a comparison with a constant does not build the object again | the object is written once in the module, and `compare` calls no copy function |
| shared, strong copies | `owners: 1n`, one `SharedArrayBuffer`, no `BigUint64Array` | as for cost, shared | the runtime files `atomic.mjs` and `shared.mjs` only |
| foreign, signed minimum | no arrow and no function expression in the module | `unsafe` costs nothing while the program runs | the same |
| f03, two calls | one entry for both calls of `readSamples` | one function for equal type arguments | one function `readSamples`, called twice (the runs of F03 count this) |
| specialization, C05 | the entries of the checked program | one function for each width, and none for a value that is only an argument | the functions named `readSamples` and `ordinary`, and how often each was called |
| borrows, readers | one entry `run`, called through its input | a function type as input makes no copy of the function for each closure | one function `run` that all closures reach |
| numeric | the constants of the checked program | an operation has the same result in a constant of a module as in a call | the library returns the constants, and the script compares them with the expected bits |
| f03, provider | the program is accepted by the frontend | a missing provider is an error of the emission, not of the source | the code JS_PROVIDER, which only the emission reports |

These tests read what the command writes. The library that gave tests access to the checked program is not needed any more.
