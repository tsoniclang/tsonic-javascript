# High-level design

## 1. Task

The backend turns a checked `Program` of the shared compiler into modules of JavaScript, which Node loads as they are. `Program` is closed: no open type, no choice of an overload, no decision about ownership is left. The backend decides how a value is represented in JavaScript and how each operation is written. It never decides whether a program is right, when something is released, or whether something is copied, moved or lent.

**First condition: native first.** The backend uses the types, the memory, the scheduling, the threads, the errors and the calls of the platform. Nothing stands above native correctness and performance. It does not imitate another target. Where the platforms differ and the specification does not fix the result, the result of this platform is right, and a program must not rely on it. A form of our own exists only where the platform cannot give what the specification fixes, or for a technical reason that section 3 names.

For JavaScript this means:

| | Native |
| --- | --- |
| types | number, bigint, text, object literals, arrays, `Uint8Array`, `Map`, `Set`, `RegExp` |
| memory | objects of the engine; the garbage collector frees them |
| scheduling | the event loop; the outcome of a task arrives in a microtask, as after an `await` of JavaScript |
| threads | workers, `SharedArrayBuffer` and `Atomics` |
| errors | `throw` with an `Error` |
| calls | functions; an object is passed by reference |

**Version.** The versions of Node that `engines` in `package.json` names: 22.18.0, 24.24.0 and 26.13.1 are the oldest of each line. The output is the same for all of them.

The language is described in the [specification](https://github.com/tsoniclang/tsonic/blob/main/spec/current/README.md) of the shared compiler. "Part 14 of the specification" is its low-level design with this number, and "part 4" alone is a part of this design. The shared compiler is also called the frontend, in the names of files and in some sentences. Ids such as J9 are rows of the [measurements](measurements.md).

## 2. From Program to the native program

    Program -> layout -> selection -> emit -> tree -> printer -> modules of JavaScript -> Node

| Step | Folder | Gives | Part |
| --- | --- | --- | --- |
| how each type and each loan is represented | `src/layout` | forms of JavaScript | [2](lld/02-values.md), [3](lld/03-loans-and-releases.md) |
| what is emitted, into which file, under which name, with which link | `src/selection` | links, modules, names | [1](lld/01-output.md#8-selection) |
| operations to statements | `src/emit` | a tree for each module | [3](lld/03-loans-and-releases.md), [4](lld/04-functions.md), [5](lld/05-tasks-and-threads.md) |
| JavaScript as data | `src/tree` | | [1](lld/01-output.md#4-tree) |
| text | `src/printer` | the text of each module | [1](lld/01-output.md#5-printer) |
| the order of the steps, start file, manifest | `src/project` | the files | [1](lld/01-output.md#9-files-of-a-build) |
| modules that a program gets if it uses them | `src/runtime` | | [1](lld/01-output.md#7-runtime) |
| reading npm packages | `libraries` | descriptions and links | [6](lld/06-libraries.md) |
| the command line | `command` | | [7](lld/07-command.md) |

The [tests](lld/08-tests.md) are part 8.

    export function half(a: mut<int32>): int32 {        function half(a, a_key) {
        a = a / 2;                                           const $1 = a[a_key];
        return a;                                            a[a_key] = $1 / 2 | 0;
    }                                                        return a[a_key];
                                                         }

`/` needs no check for zero here, because `Program` says that it cannot fail. JavaScript has no reference to a number, so a loan for change of one is a base and a key.

**One compiler checks the ownership.** JavaScript knows no owner, so nothing checks the plan of releases or a loan again. The tests compare the output with interpreters of the language ([part 3](lld/03-loans-and-releases.md#11-tests)).

**The same structure as the other targets.** The folders, the headings of the design and the names of files with the same task are those of `tsonic-cil` and `tsonic-mojo`. `layout` comes before `selection` here, because the links of functions depend on the forms of types.

## 3. Native forms

| Subject | Form | Reason | Part |
| --- | --- | --- | --- |
| instances | one function for each closed instance | the engine sees one kind of value in each function | [4](lld/04-functions.md#3-instances) |
| classes and records | an object literal with all fields in one order | one shape for all objects of a type | [2](lld/02-values.md#3-classes-and-records) |
| integers up to 32 bits, floats | number | native; `int64` and `uint64` are bigint, because a number cannot hold them | [2](lld/02-values.md#2-the-form-of-each-type) |
| absence | `null` | native; `undefined` marks empty storage | [2](lld/02-values.md#4-absence-and-unions) |
| fixed arrays and lists | an ordinary array; `Uint8Array` for bytes | small typed arrays take many times as long to make (J1) | [2](lld/02-values.md#5-fixed-arrays) |
| releases that a program can see | the plan of `Program`, with `finally` where an error can pass | the engine has no release at a fixed point | [3](lld/03-loans-and-releases.md#7-releases) |
| all other values | freed by the garbage collector | nobody can see when | [3](lld/03-loans-and-releases.md#10-what-the-platform-releases-by-itself) |
| a loan | the value or the object itself; a base and a key only if the place itself gets another value | objects are passed by reference already | [3](lld/03-loans-and-releases.md#2-the-forms-of-a-loan) |
| function values | arrows | native | [4](lld/04-functions.md#6-function-values) |
| tests of the language | written in place, only the failure is a call | faster than a helper function (J10) | [4](lld/04-functions.md#11-errors) |
| patterns | `RegExp` | native; its text is checked by the rules of the language before | [4](lld/04-functions.md#13-regular-expressions) |
| the runtime | source files that are copied | they can be read, and only those that are used are there | [1](lld/01-output.md#7-runtime) |

**Forms of our own**

| Own form | Native type not used | Reason |
| --- | --- | --- |
| a task as a generator with an object of the runtime | `async` functions | A task can be closed. `return()` of a generator runs its `finally` blocks, and nothing ends an `async` function from outside. |
| an async sequence as an object of the runtime | async generators | The same, and part 15 of the specification fixes that a second request while one is open fails. An async generator puts it in a queue. |
| a list of `uint8` as `{ data, count }` | `Uint8Array` | a typed array cannot grow |
| a slice as `{ data, start, count }` | `subarray`, `slice` | an ordinary array has no view of a part |
| an entry of a map as `{ key, value }` | the value in the `Map` | a loan of the value for change needs a place (J8) |
| an interface value as an object with a table | the object itself | an object literal has no methods, and two classes can have one form. A constructor gives the engine a class to recognise (J9). |
| a union with a tag, where members look the same | the bare value | `typeof` cannot tell `int32` from `float64` |
| `compareText` | `<` on texts | The specification orders by characters, JavaScript by units of UTF-16. |
| `Position` as `{ text, at }` | a number | a position of another text has to fail |
| `Shared`, `Weak` with a count | references of the engine | the release of the last owner has to run at once |

## 4. What the platform does not give

| Difference | What we do | Owner |
| --- | --- | --- |
| **No integers of a fixed width.** `a + b` of two `int32` can leave the range. | the wrapping of the type, or a test if the operation can fail | `emit/number` |
| **No reference to a variable.** | a variable whose place is lent for a new value is an array with one element | `layout/loan`, `emit/storage` |
| **A handler further out catches an error of a close.** The specification says that it passes. | the handler begins with a test | `emit/closing` |
| **The main thread of Node cannot wait for a lock.** | a program that needs one runs in a worker (`worker` in `tsonic.json`) | `selection/locks`, `project/launcher` |
| **Threads share only bytes.** | the value of a `Mutex` is written into shared memory, so only types with a fixed size are possible | `layout/memory`, `emit/memory` |
| **A text can contain half of a surrogate pair.** | it is refused where it comes in | `runtime/library` |
| **The letters depend on the version of Node.** | `upper` and `lower` correct an older version | `runtime/letters` |
| **`import()` calls a function with the name `then`.** | an export with this name is refused | `selection/exports` |
| **A `RegExp` keeps a place inside.** | it is set before each search | `runtime/pattern` |

## 5. Limits and refusals

What the backend cannot translate ends with a code, a message and the place in the source. An internal error is a defect of the compiler and never the answer to a correct program.

| Code | When | Owner |
| --- | --- | --- |
| JS_ROOT | the selected functions do not fit the program | `selection/exports` |
| JS_NAME | two functions would have one name, or the name is `then` | `selection/exports` |
| JS_ENTRY | code outside could not tell the members of a union apart | `selection/entries` |
| JS_PROVIDER | a function without a body has no link, two links, or one that does not fit; its library has changed; a native file does not export it; a `Mutex` is used outside of a worker or has a type that cannot be in shared memory | `selection/links`, `selection/locks`, `command/links` |
| JS_LIMIT | the value of a `Mutex` is too large, or something is nested too deep | `selection/locks`, `emit/depth`, `emit/link`, `emit/constant` |
| JS_INTERNAL | a mistake in this repository. The message has the function or the constant that was written, and the type if it was a function for a type. | `emit/module` |

The messages are in [part 1](lld/01-output.md#8-selection). JS_OPERATION of 0.2.0 has no successor: `emit` handles every operation, and the compiler checks that no case is missing. Every `Call` in a program has a closed target. A call through an interface that no class has gets the name `member_N` in the table, and it never runs because no value of the interface can exist.

**What is nested too deep**

Three limits are reported as `JS_LIMIT`, with a place in the source. Nothing of the module is printed then.

| Message | Case | Measured |
| --- | --- | --- |
| Statements are nested too deep | more than 384 blocks of core inside each other. The body of a closure is inside the block that builds it. | in `emit/depth`, before the function is written, because `emit/body` and the printer both recurse over blocks. It goes over the operations with a list, so the depth does not matter there. The place is the operation that contains the first block that is too deep. |
| Types are nested too deep | more than 256 functions for types that call each other | in `emit/link`. A function that a body asks for has the depth 1, and one that another type function asks for first has one more than that. A type that was asked for before keeps its depth, so a recursive type is not affected. The place is the function whose body asked first. |
| Constant is nested too deep | more than 256 values with parts inside each other in one constant | in `emit/constant` while it is built. The place is the function or the constant that uses it. |

The parser accepts 128 levels, but a chain of `else if` is one block deeper for each test, and a constant that the compiler evaluated can have any depth. A test writes and runs functions with the largest depth. Closures need the most stack: 512 of them inside each other took about 70 % of the default stack of Node (J12), so the limit is lower.

An expression has no limit, because a part of it gets a name.

**Limits of the platform**

| Limit | Behaviour |
| --- | --- |
| the native stack ends at some depth | a `RangeError` of JavaScript. For releases see section 7. |
| a number cannot hold every `int64` | bigint, which is slower |
| a library does not say whether it keeps or changes a list | lists and bytes are copied in both directions ([part 6](lld/06-libraries.md#5-forms)) |

## 6. State

The other parts describe the finished backend. This table says what exists. `test/cases.test.mjs` runs every shared case that has calls, and allows no refusal except those of exports and of a `Mutex` outside of a worker.

| Part of the specification | Built | Not built |
| --- | --- | --- |
| numbers, truth values ([VALUES](https://github.com/tsoniclang/tsonic/blob/main/spec/current/VALUES.md)) | all operations with their checks | |
| functions, classes, ownership, unions, generics ([2](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/02-functions.md), [3](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/03-ownership.md), [4](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/04-unions.md), [5](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/05-generics.md)) | everything | |
| closures, constants, errors ([6](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/06-closures.md), [7](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/07-evaluation.md), [8](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/08-failure.md)) | everything | |
| tasks, threads ([9](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/09-concurrency.md)) | everything | |
| sequences, async sequences, `Unknown` ([15](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/15-iteration-and-async.md)) | everything | |
| modules, targets, libraries ([13](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/13-modules.md), [16](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/16-our-libraries.md)) | everything | |
| descriptions ([14](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/14-descriptions.md)) | the reader for npm packages, native files | a class with type parameters that the caller chooses, plain data with parts that are not copied, and the other forms that [part 6](lld/06-libraries.md#the-limits-of-the-reader) names. They are left out with the reason. What section 11 of the specification lists for other targets is not needed here. |
| arrays, lists, slices, text, maps ([17](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/17-arrays.md), [18](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/18-text-and-maps.md)) | everything | |
| patterns, records, destructuring ([19](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/19-regular-expressions.md), [20](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/20-records-and-patterns.md)) | everything | |
| command ([21](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/21-command.md)) | everything | |
| `ast`, `code` ([22](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/22-ast.md), [23](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/23-code.md)) | everything. Nothing of `ast` reaches a backend. | |

Not built, and not in the specification: source maps. A statement could carry the position it came from.

## 7. Open decisions

**1. Releases of long chains.** A program can build a chain of any length:

    class File { @drop end(this: mut<File>): void { count(); } }
    @reference class Node {
        file: File;
        next: Node | null;
        constructor(next: owned<Node | null>) { this.file = new File(); this.next = move(next); }
    }

The release of a node releases the next one, by a call. A chain of 5,000 nodes is released. With 8,000 nodes in a new process, and with 100,000 always, the native stack ends: the release gives a `RangeError` of JavaScript, a handler of the program catches it, and none of the nodes is released (J15). The specification does not say what holds.

| | The language promises every length | The language does not promise it |
| --- | --- | --- |
| release of a type that contains itself | a loop with a list of pending work, not measured here | calls; a long chain ends with this error, after which nothing of it is released |
| what a programmer has to do | nothing | release long chains in a loop of their own |

Recommendation: promise it. The decision holds for every target. Until then nothing is built that excludes one of the two.

**2. `node:` and `js:` outside of JavaScript.** Parts 13, 16 and 21 of the specification plan these libraries for every target:

    import { readFileSync } from "node:fs";

Here they are the platform itself, so nothing depends on the answer. The question is in the design of the other targets, which would have to rebuild them. If they are left out there, a program for several targets has one small file for each: `files.js.ts` with `node:fs`, and one for each other platform.

Recommendation: leave them out there, as "native first" says.
