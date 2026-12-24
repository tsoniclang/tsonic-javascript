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
        translate.mjs         a case of 0.2.0 in the form that this command takes
        spelling.mjs          a source and a script of 0.2.0 in the present language
        difference.mjs        two outcomes compared, and the differences that are intended
        intended.mjs          the rows of intended differences
        corpus/               one folder for each group, one file for each case
      support/
        project.mjs           a program for a test: write, compile, run
        calls.mjs             how often a function of the output was called
        foreign.mjs           a program with native files
        magnitude.c           a native function for one of those
        recorder.mjs          the program of F03 and its native file
        trace.mjs             a program that notes events
        packages.mjs          a project with packages ([command.md](command.md), section 9)
        standin.mjs           takes the steps of the reader in place of the command
        written.mjs           a generic function, and the same with its types written into the body

`cases`, `command` and `spelling` import nothing of the others, and `translate` only `spelling`. `outcome` uses `command`, and `run` uses all of them. `test/cost/run.mjs` compiles the programs that it measures with `cases`, `translate` and `outcome`.

## A case

A file is `corpus/<group>/<name>.json`. The group is the test file that the program comes from. The name is taken from the title of the test, with a number if the test compiles several programs.

| Field | Content |
| --- | --- |
| `arguments` | the arguments of the command of 0.2.0, without the `node` and the driver before them. The output folder is always `out`. |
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

`outcome(case, command, folder)` writes the files into a new folder, runs `node command arguments`, and then the runs, one after the other.

**The form of a case.** A case is written as 0.2.0 takes it. `translated(case)` makes the case for this command ([command.md](command.md)), with what was recorded. `record` and `--exact`, which run 0.2.0, use the case as it is.

| 0.2.0 | This command |
| --- | --- |
| `--app FILE` or `--library FILE --export NAME`, `--worker`, and every source in the arguments | `tsonic.json` with `main` or `exports`, `worker` and the folder itself as `source`; the arguments are `build` |
| `main.ts@30`, the place of a finding of the backend | the line and the column |
| `--contracts FILE`: rows with the offset of each function | `<name>.rules.json` beside the module, with the same facts under the names of the functions. The facts are translated as in the comparison of projects in the frontend (`test/projects/providers.mjs`). |
| `--providers FILE`: rows with a specifier and a symbol | the native file `<name>.mjs` beside the module. If the provider has another name, the native file exports its functions again, because the scripts of the case import the provider. If there are no providers for a module, it has no native file. |
| rows of `bindings` in the recorded manifest | the row that this command writes for the same function |
| `import { Shared } from "tsonic/resources"`, and the same for `tsonic/core` and `tsonic/collections` | nothing: the language knows these names. The import is replaced by blanks, so the positions in the messages stay. |
| `FixedArray<T, N>`, `Fin<N>` | `T[N]`, `Index<N>` |
| `new FixedArray<T, N>(a, b)`, `new FixedArray<T, N>()` | `[a, b]` with the type `T[N]`, `new T[N]()` |
| the name of a failure as the message of an error, in the scripts and in the recorded output | the text of the failure |
| a typed array in a script, as an argument or as an expected result | an ordinary array with the same numbers |

What a contract or a provider says beyond that, such as a revision or evidence, has no place in the new form. A case that 0.2.0 refused only for this reason has a row of intended differences.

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

### The list of the frontend

One row for each entry of the list in `HLD.md`, in its order. The first column has the first words of the entry. A name in the last column is a case of this corpus. A name after the word case belongs to the [cases of the frontend](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/12-cases.md), whose `intended.mjs` has a row for it.

| Entry | Reason | Shown by |
| --- | --- | --- |
| Record types and object literals, `has`, `switch` over a union | They are new forms of the language. | the case groups `records` and `unions/switch`; the rule for the forms in `test/cases/forms.mjs` of the frontend |
| An import that no module of the program and no library answers is LINK07 | A library is found by its name and not by a file, so the finding says why the name has no answer. | the case group `modules/modules` |
| `...` is one token | The reader takes the longest token, as for every other sign. | the case group `functions/parameters` |
| After an error in the head of a declaration | A finding that only follows from a broken name does not help. | the case group `modules/names` |
| Generated JavaScript text changes | The output is made from the closed program and not from checked syntax. Checks that cannot fail are left out, and an address is passed only where a value can be replaced. | no comparison reads the text; the cost tests measure size and speed |
| A function with a type error | A body with a type error has no complete operations. An ownership error in it can be a consequence of the first error. | `language/a-type-error-together-with-an-ownership-error` |
| Work limits count language events | The number of internal rows changes with every change of the compiler. The events belong to the program. | the group `limits`: the dimension is compared, the numbers are not |
| References from another program | The functions take texts and numbers, and a result is plain rows. A caller has no reference that could belong to another program. | not visible with the command |
| An input of a call can read what the call changes | The call changes the place after all its inputs were read. | the groups `loans/read-before-change`, `loans/compound` and `loans/waiting-loans` of the frontend |
| `replace(place, value)` is new | It is a new operation of the language. | the groups `ownership/replace` and `ownership/replaced-values` of the frontend |
| Of several inputs that a result can come from, a number, a truth value or a text that is only read does not count | Nobody means the index of a function that gives an element. | the group `loans/chosen-inputs` of the frontend |
| A written `null` can be lent for reading | It has no parts and no owner, so nothing can change or end it. | the group `loans/null-loans` of the frontend |
| A class can implement a generic requirement | The requirement is compared after the substitution. `T | null` is then the ordinary type `int32 | null`. | `language/a-generic-requirement-that-becomes-nullable` |
| Moving a releasable arm out of a union | The new owner gets the value. 0.2.0 lost it on the way. | `language/a-releasable-arm-moved-out-of-a-union` |
| A copy of a project object | A project is an ordinary object with readonly fields. A check that an object is genuine costs an accessor for each field and cannot be written for another target. | not visible with the command; `test/project/input` of the frontend |
| An input row or a key | The functions take texts, so there is no such object. | not visible with the command |
| At the normal end of a block | The error happens where the scope ends. The range of the whole block does not say that. | case `classes/fields:constructor-completion-read-authority-visibility-2` |
| A hole on a failure edge | Each error needs its own repair, so one does not hide another. | cases `ownership/scope-ends:two-owners-on-one-edge` and `a-hole-and-an-owner-on-one-edge` |
| Cleanup is a use of each loan | The hook runs after the value behind its loan was released, and reads it. | case `ownership/scope-ends:hook-reads-an-owner-that-ends-first` |
| A temporary whose hook can read a loan | The hook runs at the end of the expression, after the last operand was read. It can change what that operand has read. | case `ownership/scope-ends:later-operand-meets-the-loan-of-a-temporary` |
| An owner declared in the header of a `for` | The scope of the header ends after the loop on every path, also after a `break`. | case `ownership/field-loops:outer-for-initializer-field-owners-5` |
| If the value of an assignment moves the owner | The destination no longer exists when the value is written. The access error alone does not say that. | case `ownership/scope-ends:value-moves-the-owner-of-the-destination` |
| If one call has two independent access conflicts | Each conflict needs its own repair. | case `arrays/build:choice-indexing-protects-possible-bases-4` |
| When a loan escapes through a store | Both arms of a choice can lend the same storage. The place of one loan would hide the other path. | case `ownership/scope-ends:either-arm-of-a-choice-escapes` |
| Source nesting is at most 128 levels | The compiler calls itself for nested source. A fixed number gives the same result on every host and target, and the stack of a host does not. | cases `limits/budgets:blocks-129` and `parentheses-of-a-value-129` |
| An arithmetic operation, conversion or shift that cannot fail | A path that does not exist needs no owner to be finished on it. The target leaves out the check for the same reason. | cases `failure/cleanup:hook-handles-every-error-body-4` and `failure/paths:handler-counts-for-end-function-4` |
| Checks that depend on the paths to a place | Code that no path reaches never runs, so a second store or a wrong path in it changes nothing. | cases `failure/facts:code-no-path-reaches-says-1` and `failure/constructors:readonly-field-stored-once-on-7` |
| A type error behind an operand that never returns | The end of the function is not reached, so no result is missing there. | case `failure/paths:nothing-follows-operand-never-returns-9` |
| What a finalizer changes holds after the `try` | The finalizer runs last. The fact from before it can be wrong. | cases `failure/facts:finalizer-changes-holds-afterwards-5` and `-7` |
| `return` with its value on the next line | Both changed the meaning of a program without a word: the value was never returned, and the backslash was lost. | `examples/driver-points-to-unknown-escapes-and-the-first` and `-2` |
| A method such as `on(this: mut<Events>, f: owned<() => void>): void { this.all.add(move(f)); }` | The caller knows which loans a function holds, so the check is there. | the group `loans/kept-inputs` of the frontend |
| A method that keeps an input cannot supply | A caller of the interface sees only what the interface says. | the group `loans/kept-inputs` of the frontend |
| A function that stores a view in a `@reference` object | A loan is a value. Whoever gets it by read can store a copy of it just like an owner. | case `closures/retention:function-can-keep-view-only-1` |
| While a sequence or a task is being closed | Nobody asks the body for a value or gives it one while it is closed. | case `concurrency/waiting-loans:no-suspension-while-sequence-closed-2` |
| A value that a generator yields | The consumer can keep the value longer than the generator exists. | case `concurrency/waiting:task-sequence-as-value-6` |
| Closing a task or a sequence can fail | Closing runs finalizers and hooks of the body. | case `concurrency/waiting-sequences:closing-task-sequence-can-fail-1` |
| If a release fails after a `return` has its result | The result belongs to nobody then, and a value with a `@drop` method has to be released exactly once. | cases `failure/released-handlers`, `failure/release-after-a-finalizer` and `failure/several-lost-results` |
| What a definition does only for some types is decided in the instance | The definition is right for the types for which nothing fails. The instance has the types and says which one is wrong. | cases `generics/cleanup-methods`, `ownership/known-arms:an-open-arm-that-an-instance-lets-fail` |
| An assignment knows what the tests before it say about the old value | A place that was tested as `null` holds nothing that could be lost. | cases `ownership/conditions:a-field-that-was-null`, `ownership/conditions:an-arm-that-is-released-once`, `generics/instances:after-an-early-return` and those behind it |
| A part of a condition that never returns is a way out of its own | Each way on which the owner is lost has its place. | case `ownership/conditions:with-an-owner-that-is-lost` |
| A local of a function type that only gets one arrow | What the arrow does is known, so nothing has to be assumed about its thread. | case `concurrency/thread-bounds:variable-that-gets-one-function` |
| `ast<T>()`, `ast(r)`, an input of the type `ast<F>` | They are new forms of the language. | the case groups `ast` and `code` of the frontend |
| A bound can be a union of numeric types | A function for several numeric types is written once, and each instance has the operations of its type. | cases `generics/numeric-bounds`, `generics/numeric-members`, `generics/numeric-operators`, `generics/numeric-values`, `generics/numeric-tests`, `generics/numeric-failures` |
| A generic method can have a result such as `F<B>` | The result is compared after the type constructor of the interface has its value. | cases `interfaces/interfaces:a-class` to `interfaces/interfaces:from-an-owned-value` |
| A function cannot return a closure whose release uses a loan | The type of a function does not say what its release reads, so a caller could change that value too early. | `test/verify` of the compiler; no older test returns such a closure |
| A captured value that is missing at the end of an arrow | The end of the body is the point where the captures have to be whole again. | cases `closures/capture-lifetimes:capture-whole-after-each-call-4` and `closure-without-move-cannot-take-2` |
| If the value of a local was refused | The second finding only follows from the first. | cases `closures/arrow-control:loop-rechecks-delayed-constant-demand-2` and `concurrency/suspension:task-frame-cannot-retain-borrowed` |
| FIELD04 names the member and the type of the value | A person sees what the value has instead of the name, and two types with the same short word can be told apart. | cases `classes/fields` and `functions/written-types` of the frontend |
| Returning an arrow that changes a local | Types are checked before ownership, and a function with a finding there is not checked for ownership. | cases `closures/captures:move-takes-every-used-variable-8` and `ownership/terminal-ownership:mandatory-owner-cannot-be-captured` |
| A generic function can put a value of an unknown type | Whether nobody could finish the value depends on the type argument. The same function is correct for a number. | cases `closures/capture-lifetimes:finish-in-closure-9` and `interfaces/interface-duties:interface-of-generic-class-1` of the frontend |
| FINISH02 for a value in shared storage | The class with the `@finish` method says what is missing. | cases `ownership/open-ownership:finish-in-shared-storage-1` to `-4` of the frontend |
| FINISH02 for a value that is overwritten | The declaration says what is lost. The write is already the place of the finding. | cases `ownership/terminal-ownership:mandatory-owner-cannot-be-overwritten` and `classes/hook-declarations:finish-method-cannot-replace-receiver-2` |
| DROP03 for a hook that hands its receiver on | The place shows the value that has to change. | cases `ownership/terminal-ownership:active-drop-receiver-cannot-be-more-more` and `-more-more-more` |
| If a place may not be written | The place and the value are two mistakes. A trial of an arrow needs the type of the value. | the group `syntax/recovery` of the frontend |
| A generic body is refused for an origin only | The body is correct for each `U` without a loan. Only an application knows more. | the group `closures/contextual-calls` of the frontend |
| An arrow with more parameters | The arrow has to change, and not the choice of the function. | the group `closures/contextual-calls` of the frontend |
| A hole in the receiver of a method call | The place is the expression with the hole and nothing else. | cases `ownership/nested-fields:nested-field-holes-reject-ancestor-3` and `loans/argument-order:lifetime-runs-through-all-arguments-4` |
| An access in a branch that never returns | No path has both the access and the call. | cases `ownership/owned-choices:prior-exclusive-grant-blocks-only-8` and `inactive-call-still-checks-own-2` |
| The thread rule decides a closed type | Whether a value may change its thread depends on the methods that really run. | `test/program` of the compiler |
| Each type argument that relies on a method | Each type argument needs its own repair. | the files `concurrency/thread-bounds` and `concurrency/threads` of the frontend |
| SEND01 is related to the first reason in the source | A release is a reason like an operation. | the group `concurrency/thread-bounds` of the frontend |
| A value that has to be finished and lives across | The body can be closed at each of these points. | case `concurrency/waiting-loans:what-caller-lends-task-sequence-2` |
| A task whose result has to be finished | The task still makes the value, and nobody is left who finishes it. | case `concurrency/waiting:operand-await-values-task-22` |
| A moving arrow that uses the payload | The payload stays in the shared storage. The arrow needs an owner of the storage. | the file `concurrency/storage-operands` of the frontend |
| A changeable loan of only a part of a union | A write through the loan would change the value and not the tag. | case `unions/union:part-of-union-lent-for-change-2` |
| A yielded value gets the element type | A yielded value goes to the consumer as a returned value goes to the caller. | case `concurrency/waiting-sequences:open-types-yielded-values-3` |
| If the result of an async function depends | The function itself is correct. Only a caller knows how long the loan lasts. | the group `concurrency/suspension` of the frontend |
| An object with loans that is made from a temporary | An object whose loan is not used later reads nothing that is gone. | case `concurrency/waiting-sequences:stores-around-suspension-2` |
| A loan that a suspension has ended | The use is the place that has to change. | case `concurrency/suspension:view-remains-borrowed-through-owned` |
| An input that waits for the next one | The loan stays only if it surely refers to one temporary of the frame. | case `concurrency/suspension:temporary-waits-2` |
| An owner of an open type that lives across | The value may not live there at all, so its thread is a second question. | case `concurrency/waiting:owners-live-across-suspension-7` |
| A task and a sequence stay on the thread that started them | No other thread can go on with a body that waits, so nothing in it changes its thread. | the group `concurrency/one-thread` of the frontend |
| `await` of something that is not a task | The type of the operand is checked before ownership. | case `concurrency/storage-operands:operands-members-library-types-3` |
| A constructor that calls a method before | The method can read each field. | `test/verify` of the compiler |
| For `const x = true || input` | The input is what makes the value unknown. | the group `constants/comptime` of the frontend |
| If neither operand fits a declared operator | Both operands are wrong, and each can be corrected. | the group `classes/declared-operators` of the frontend |
| After a refused declaration | What follows from a refused declaration is not a second mistake. | the group `syntax/recovery` of the frontend |
| A refused expression gives one finding | The second finding only follows from the first. | the group `generics/wildcards` of the frontend |
| After `x += f(x)` | The type of a compound assignment is known without its value. | the group `numbers` of the frontend |
| In the choice between candidates | The answer that is missing can decide whether the body returns. | the group `closures/contextual-calls` of the frontend |
| Copying a number in an evaluation charges no bytes | The limit for bytes counts what is allocated. | `limits/evaluation-bytes` |
| Calling a name that is no function | The name has to change. The type arguments follow from it. | case `syntax/names:call-of-name-3` of the frontend |
| The message of an error | A text says what is wrong. The name of the fault is in the field `category` of the output. | the group `faults`; the translation of a case knows both |
| A value of an open type that can be copied | It has no release, so nothing has to be finished. | not in the corpus |
| A value that has to be finished and is overwritten with `null` | A value is lost once. A second finding at the end of the block names a place where nothing is left. | case `ownership/known-arms:local-that-has-a-value-on-one-path` of the frontend |
| Generic definitions are proved before | The program is only formed from generic definitions that are in order. | case `ownership/finish-edges:generic-first-1` of the frontend |
| A shift width or an index that only the evaluation gives | What is wrong in a function does not depend on what the compiler ran before it checked the function. | the groups `constants/later-values`, `constants/later-places`, `constants/later-failures` and `constants/captured-values` of the frontend |
| If the shift width of a function | The width is the mistake. The constant only follows from it. | case `constants/order:width-from-constant-2` of the frontend |
| If an evaluation fails with an error that a cleanup method lets out | A cleanup method has one answer, whether a constant runs it or not. | the groups `constants/cleanup-in-constants` and `constants/later-failures` of the frontend |
| A finding that depends on the type arguments is related to the application that names them | The application gives the values that the finding depends on. | the case `constants/later-instances:a-shift-one-call-further` of the frontend |
| The operands of `&` | The expected type reaches every operand of the other arithmetic operators too. | the group `numbers/bit-operands` of the frontend |
| A loan that is made from the payload | What is not there cannot be lent, so nothing can change under the loan. | the group `loans/absent-arms` of the frontend |

The last entry of the list says that any other difference is a defect.

## The command

    node test/replay/run.mjs compare DRIVER [CASE ...]
    node test/replay/run.mjs record DRIVER [CASE ...]

`compare` prints the differences of each case and a count, and ends with status 1 if there is one. Without the name of a case or a group it takes all. For `DRIVER` it accepts the path of a file. `record` writes the outcomes into the corpus. It is used with 0.2.0 only, and again only if a case is added.

Rows apply to the new compiler. To compare 0.2.0 with its own record, `--exact` as the first option ignores them.

Cases are independent, and up to four run at the same time. The folders are created below `.temp` and stay there, so a difference can be examined.

## Tests

`test/replay.test.mjs` uses a small command in place of a compiler. The source says what it does, so each form of an outcome has a test: accepted, refused with each form of a place, limited, a stack trace, and an end by a signal. The other tests change a copy of recorded data in every part (result, code, place, order, manifest, output of a run) and expect exactly this difference, and they check the rules for rows. One test reads the whole corpus: each case is complete, each file of `examples` occurs in one, each row has its case, and each number of `output.md` in a row exists there. Another test compares the table above with the list in `HLD.md`, which it reads beside the installed `@tsonic/host`.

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
