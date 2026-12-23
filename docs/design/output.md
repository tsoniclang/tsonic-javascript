# Low-level design: JavaScript output

Covers `src/tree`, `src/printer`, `src/runtime`, `src/selection` and `src/project`. `src/layout` and `src/emit` are in [layout-and-emit.md](layout-and-emit.md). The high-level design is `spec/current/HLD.md` in tsonic, section 9.

    Program -> layout -> selection -> emit -> tree -> printer -> text
    project runs these steps and gives the files and the manifest

Another backend repeats the folders. It has its own tree and printer, because those describe its target language.

## Directory structure

This is the complete list of the files in `src`. `test/structure.test.mjs` compares it with the disk in both directions. A file is added, moved or renamed here first. A file that is planned is marked `(not written yet)`; the mark goes away in the commit that adds the file.

    src/
      index.ts                what a caller of the backend can use
      tree/                   JavaScript as data
        binding.ts            bindings and labels
        block.ts              the statements of a block
        expression.ts         expressions
        intrinsic.ts          JavaScript globals that generated code uses
        literal.ts            literals and keywords
        module.ts             items of a module
        operator.ts           operators
        precedence.ts         binding strength
        routine.ts            parameters and body of a function
        rows.ts               rows of one type with lists of them
        run.ts                a list in the pool of one row type
        statement.ts          statements
        tree.ts               one output module
      printer/                the only place that produces text
        code.ts               expressions, statements and functions
        module.ts             imports, items, exports
        names.ts              the final name of each binding
        numbers.ts            numeric literals
        repeats.ts            the text of statements that are printed more than once
        strength.ts           where parentheses are needed
        words.ts              reserved words, identifiers, quoting
        writer.ts             the growing text
      runtime/                files that a program gets if it uses them
        atomic.mjs
        catalog.ts            the list of all runtime functions
        bytes.mjs
        fault.mjs
        files.ts              the runtime files that the output uses
        library.mjs
        map.mjs
        mutex.mjs
        position.mjs
        promise.mjs
        round.mjs
        sequence.mjs
        slice.mjs
        text.mjs
        array.mjs
        shared-worker.mjs
        shared.mjs
        task.mjs
        worker.mjs
      layout/                 how values and loans are represented
        bodies.ts             one number for each body and each slot of the program
        fixed.ts              types whose objects never change
        key.ts                what is known about the key of an address
        layout.ts             the answers of all files
        loan-graph.ts         where loans go, and what follows from it
        loan-nodes.ts         one number for each storage that can hold a loan
        loan-place.ts         which loans only name a place
        loan-scan.ts          the operations that make, pass on or use a loan
        loan.ts               the answers about loans
        memory.ts             the size of a type in shared memory
        order.ts              the operations of a body as they are written
        place.ts              steps and types of a place
        release.ts            types that have something to release
        shape.ts              the form of each closed type
        thread.ts             how the owners of a `Shared` are counted
        union.ts              the tag of each arm
        view.ts               the names in an interface value
      selection/              what is emitted, into which file, under which name
        bindings.ts           external functions and what implements them
        diagnostic.ts         why a program cannot be emitted
        exports.ts            the functions that the caller can use
        links.ts              names between modules
        locks.ts              whether the output can use a `Mutex`
        modules.ts            which module becomes which file
        operands.ts           the constants that an operation reads
        options.ts            what the caller selects
        reach.ts              what the exported functions need
      emit/                   from operations to the tree
        array.ts              fixed arrays
        body.ts               one body, operation by operation
        build.ts              objects, and which file builds the other values
        call.ts               calls
        closure.ts            what a closure uses, and its release
        closing.ts            handlers that an error passes while the body is closed
        compute.ts            arithmetic, comparison, tests and their operands
        constant.ts           constants
        control.ts            branches, loops, written `try`, ways out
        depth.ts              how deep the blocks of a body are nested
        expression.ts         short functions that add an expression
        flags.ts              the variables that say whether an owner is there
        frame.ts              statements and open expressions of one body
        helper.ts             functions for one type
        homes.ts              where each slot is declared
        levels.ts             blocks and `try` blocks as one tree
        link.ts               bindings for what a module refers to
        literal.ts            which objects are written as one literal
        memory.ts             load and store in shared memory
        module.ts             one output module
        number.ts             arithmetic, comparison, conversion
        outline.ts            the blocks of a body as a tree
        place.ts              places and addresses
        plan.ts               what is known about a body before it is written
        regions.ts            which operations of a scope a `try` contains
        releases.ts           the lists of releases of a body, without the releases that do nothing
        exits.ts              the exits of each operation, and which releases can fail
        cases.ts              the different lists of a region, and their numbers
        release.ts            a list of releases as statements
        result.ts             the way from an operation to the slot of its result
        scope.ts              releases on each way out
        shared.ts             the operations of `Shared` and `Weak`
        source.ts             the body that is translated and the answers about it
        storage.ts            where the slots of a body are
        suspend.ts            tasks and sequences
        table.ts              the constructor of the interface values of a class, with its table
        tails.ts              lists of releases as statements that several exits share
        transfer.ts           moves, copies, loans, stores
        union.ts              which arm is active, and a value in a wider union
        view.ts               interface values
      project/                from modules to files
        emission.ts           the order of the steps, and the result
        files.ts              a generated file
        launcher.ts           `start.mjs` and `worker.mjs`
        manifest.ts           `manifest.json`

Imports of `src/platform/format.ts` are external functions on text. `scripts/target-sources.mjs` describes them; there is no such file.

The reference for the behaviour is `@tsonic/javascript` 0.2.0 on npm. Section 8 lists the intended differences.

The tables below and in [layout-and-emit.md](layout-and-emit.md) say what each file owns.

## 1. Imports

The folders have one order, and a folder imports only from earlier ones. No file imports in a circle.

| Folder | Reads of the frontend |
| --- | --- |
| tree | `base` and `platform` |
| runtime | `base`. It has the .mjs files, `catalog.ts` and `files.ts`. |
| printer | `base` and `platform` |
| layout | `Program` |
| selection | `Program` |
| emit | `Program` |
| project | `Program` |

`Program` stands for the folders `program` and `core`, and for what their rows refer to: `types`, `names/standard`, `source/project`, `source/external` and `syntax/operators`. `base` and `platform` come with it. `index.ts` is after all folders. `test/structure.test.mjs` checks the order, the circles, the length and the inputs of functions, and that nothing is declared without a use. It gets the rules from the frontend, so another backend uses the same ones.

`tree` and `printer` do not know the language Tsonic. They could print any JavaScript that the tree can express.

## 2. Tree

One `Tree` per output module. It owns all rows of that module and is dropped after printing. Rows refer to each other by `Id`. All rows are implicitly copyable: lists of children are stored in a pool and a row holds a `Run`.

    class Run<Row> { first: uint32; count: uint32; }

| File | Types |
| --- | --- |
| run.ts, rows.ts | `Run`, and `Rows<Row>`: all rows of one type with the pool for lists of them |
| block.ts | `Block`: the statements of a block. A function body belongs to an expression, so a block does not name the type of its statements; otherwise the files would import each other. |
| binding.ts | `Binding { wanted: string \| null }`, `Label` |
| operator.ts | `UnaryOperator`, `BinaryOperator`: named constants with text and strength |
| precedence.ts | the binding strength of every kind of expression |
| intrinsic.ts | `Intrinsic`: the closed list of JavaScript globals that generated code uses, such as `Math.imul`, `Atomics.load`, `Float64Array` |
| literal.ts | `TextLiteral`, `TruthLiteral`, `IntegerLiteral { negative, magnitude }`, `WideLiteral { high, low, signed }`, `FloatLiteral { high, low, single }`, `Keyword` with the constants for `null`, `void 0` and `this` |
| expression.ts | the union `Expression` |
| statement.ts | the union `Statement` |
| routine.ts | `Routine { parameters, body }`, `RoutineForm` with the constants plain and generator |
| module.ts | `ModuleItem`: `Import`, `Export`, `Reexport`, `FunctionItem { binding, form, routine }`, `ConstantItem`, `StartItem { value, waits }` for what runs when the module is loaded: the start of a launcher, and the prototype of a constructor. With `waits` the module waits for the promise that the value gives. |
| tree.ts | `Tree`: the rows of every type |

**Expressions**

| Class | Fields |
| --- | --- |
| `Reference` | binding |
| `Intrinsic` | - |
| literals | see above |
| `Member` | object, name |
| `Element` | object, index |
| `Invoke` | callee, inputs |
| `Create` | an intrinsic or the binding of a constructor, inputs |
| `Unary` | operator, operand |
| `Binary` | operator, left, right. `&&`, `\|\|` and `??` are operators. |
| `Choice` | test, yes, no |
| `Assign` | target, value |
| `Sequence` | items |
| `ArrayBuild` | items |
| `ObjectBuild` | fields as a run of `FieldValue { name, value }` |
| `Arrow` | routine. It has no form, so a generator arrow cannot be expressed. |
| `Anonymous` | form, routine: a function expression, used to start a generator in place |
| `YieldValue` | value or null |

**Statements**

| Class | Fields |
| --- | --- |
| `Evaluate` | value |
| `Constant` | binding, value |
| `Variable` | binding, value or null |
| `Return` | value or null |
| `Raise` | value |
| `If` | test, yes, no or null |
| `Repeat` | label or null, test or null, step or null, body |
| `Break`, `Continue` | label or null |
| `Protect` | body, exit: `Caught { binding or null, handler, finalizer or null }` or `Finalized { finalizer }` |
| `Group` | label or null, body |
| `Tail` | statement, rest: a statement and the one after it, which can be a `Tail` again. The ends of several blocks can be the same row. Neither of them declares a binding. |

The exits of `Protect` are types of their own, so an empty one cannot be expressed.

**Bindings, not names.** `emit` creates a binding with the name that the programmer wrote, or `null` for a temporary. It refers to the binding by its id. It never builds a name, checks for a conflict or looks for a free prefix.

## 3. Printer

The only code that produces JavaScript text.

    export function printModule(tree: Tree): string

| File | Owns |
| --- | --- |
| writer.ts | the growing text, line breaks and indentation. Text is appended once; no string is built and then indented again. |
| names.ts | the final name of each binding |
| words.ts | reserved words, valid identifiers, quoting |
| repeats.ts | for each `Tail` the depth at which it was printed last, and a text for it and some statements after it if it was printed twice at this depth |
| numbers.ts | text of numeric literals |
| code.ts | expressions, statements and functions. They contain each other, so they are one class; everything that does not recurse is in the files above. |
| module.ts | imports, items, exports |

**Names.** The wanted name is kept if it is a valid identifier, is not the root of an intrinsic and is not used by another binding that is visible at that point. If it is only taken, a number is added: `value_1`. If it is not a valid identifier, the binding gets a generated name like a temporary: `$1`, `$2`.

All names of a scope are given when the scope is entered: first the module, then the parameters of a function, then every block with all its declarations. An arrow can refer to a binding that is declared later in an enclosing block, so that binding has its name before the arrow is printed and no inner binding can take it. When a block ends, its names are free again, so two loops one after the other can both use `i`. The result depends only on the tree.

**Statements that several blocks share.** A `Tail` is one row of the tree, however many blocks end with it. A binding has one name as long as it is visible, and a `Tail` declares none, so its text depends only on the depth. The first time it is printed like every other statement. The second time at the same depth its text is kept. Each later time this text is joined with the one of the statements after it, up to 64 statements, and appended as one piece. So N exits that release up to N owners need N rows and N texts, and for the output, which grows with the square of N, only pieces of 64 statements are appended.

**Parentheses.** Printed only where they are needed. Special cases of the JavaScript grammar: a statement that begins with `{` or `function`, an arrow body that begins with `{`, `??` beside `&&` or `||`, a negative left operand of `**`, a number before a dot, `yield` and assignment as operands.

**Members.** `object.name` if the name is a valid identifier name, otherwise `object["name"]`. In an object literal the field `__proto__` is written `["__proto__"]`, because the plain form sets the prototype.

**Depth.** Printing recurses over the tree. `emit` bounds the depth of what it builds: blocks, expressions and constants (section 9 of [layout-and-emit.md](layout-and-emit.md)). A left chain of binary operators, members and calls is printed by a loop.

## 4. Runtime

Real `.mjs` files with their own tests, copied into the output if they are used. A runtime file knows no Tsonic type.

| File | Functions | Needs |
| --- | --- | --- |
| fault.mjs | `divisor`, `overflow`, `shift`, `conversion`, `bounds`, `missing`, `otherText`, `emptyText`, `reentry` `(operation, site, start, end)`: the failures of the language. Each throws and never returns. | |
| round.mjs | `round32(value)`: exact `bigint` to `float32` | |
| array.mjs | `change(array, positions, values)`: puts the values into the array and returns it | for a constant array that is mostly zero |
| task.mjs | `startTask(frame, release)`: a task with `take(consumer)` and `close()` | |
| atomic.mjs | `createAtomic(Kind, value)` | |
| mutex.mjs | `createMutex(size, store, value)`, `lock(mutex, load, operation, site, start, end)`, `unlock(guard, store)` | fault |
| shared.mjs | `share(value)`, `retain(handle)`, `upgrade(handle)`, `leave(handle)`: owners on one thread, counted by a number | |
| shared-worker.mjs | `shareAcross`, `retainAcross`, `upgradeAcross`, `leaveAcross`: owners in several threads, counted by a `bigint` in shared memory. `keepLocal(handle)` marks a handle that cannot be posted. | |
| worker.mjs | `launch()`: starts `worker.mjs` in a worker | |
| bytes.mjs | a list of `uint8` as `{ data, count }`: `makeBytes(data)`, `addByte`, `popByte`, `removeByte`, `clearBytes`, `reserveBytes`, `resizeBytes`, and `copyPart(data, start, end)` for a library | |
| slice.mjs | `checkPart(count, from, to, …)`, `checkSplit(count, at, …)` | fault |
| map.mjs | `entry(map, key, …)`, `put(map, key, value)`, `take(map, key)` | fault |
| text.mjs | `compareText`, `countCharacters`, `countBytes`, `trimText`, `splitText`, `encodeText`, `decodeText`, `textOfCode`, `showDouble`, `showSingle`, `readInteger`, `readWide`, `readDouble`, `readSingle` | fault |
| position.mjs | `startOf`, `endOf`, `placeIn`, `placeAt`, `findText`, `findLast`, `afterText`, `codeAt`, `nextPlace`, `previousPlace`, `sliceText` | fault |
| library.mjs | `textFrom(value)`, `errorFrom(value)`; for an `Unknown`: `readText`, `readTruth`, `readWhole`, `readWideWhole`, `readFloat` | |
| promise.mjs | `awaitPromise(promise, receive)`, `promiseOf(task, give)` | library |
| sequence.mjs | `startSequence(frame, releaseItem, releaseInputs)`, `Item` | |

`…` stands for `operation, site, start, end`, as in `fault.mjs`. The last eight are written and tested, and `emit` does not use them yet ([values.md](values.md), section 8).

`leave` answers whether this was the last owner. The caller then takes the value out of the handle and releases it, because only generated code knows how.

A task waits for any object with `take` and `close`, so a platform can provide its own tasks. If a task is closed, it closes the task it waits for, runs its own cleanup and releases a result that nobody received.

`catalog.ts` lists every function as a constant `RuntimeFunction { file, name }`, and for each file the files it needs. `emit` can only call what is in the list. A test compares the list with the exports of the files.

**Checks are written in place.** Generated code tests, and only the failure is a call:

    if (index >= row.length) bounds("Index", site, 599, 616);

Measured with Node 26.13.1 on a loop with one division, one index and one checked addition:

| Shape | ns per round |
| --- | ---: |
| helper functions in the same module, as in 0.2.0 | 3.18 |
| helper functions imported from a runtime file | 3.63 |
| test in place, failure imported | 2.15 |

`site` is a constant of the module with the package and the source path.

**Code that depends on a type** is not runtime. Copying, releasing and storing a type in shared memory are functions that `layout` describes and `emit` builds as trees, once per type and module. `mutex.mjs` gets the load and store functions of the type as inputs. Each is called as `load(view, offset)` and `store(view, offset, value)`.

## 5. Selection and project

`selection` answers everything that `emit` has to know about other modules. `project` runs the steps and collects the files.

| File | Owns | Excludes |
| --- | --- | --- |
| selection/options.ts | what the caller selects, one choice after the other: exports, bindings, main thread or worker | whether the selection is valid |
| selection/diagnostic.ts | `JavaScriptDiagnostic`, the codes, the place in the source | |
| selection/exports.ts | the functions that the caller can use and their exported names; codes JS_ROOT and JS_NAME | names between modules |
| selection/reach.ts | which functions, module constants and external functions those need, and which of them are used in another module | the text of anything |
| selection/operands.ts | the constants and module constants that one operation reads | what the blocks inside it read |
| selection/bindings.ts | an external declaration and the module function that implements it, with its evidence; code JS_PROVIDER | loading or running it |
| selection/modules.ts | which source module becomes which output file, and what is defined in it | |
| selection/locks.ts | for each `Mutex` that is used whether the thread and the value allow it; codes JS_PROVIDER and JS_LIMIT | the layout in memory, which is in `layout/memory` |
| selection/links.ts | the names under which modules export to each other and to the caller | names inside a module, which the printer chooses |
| runtime/files.ts | `RuntimeFiles`: the runtime files that the output uses and everything those need | copying them |
| project/files.ts | `JavaScriptFile`: the path and the text of a generated file | |
| project/launcher.ts | `start.mjs` and, for workers, `worker.mjs`, as trees. `start.mjs` waits for `launch()`: if it is loaded in a worker, an error of the program is the error of its import. | |
| project/manifest.ts | the data of `manifest.json` | writing it |
| project/emission.ts | the order of the steps, and the result: a project or one diagnostic | bodies, which `emit` translates |

    options -> exports -> reach -> bindings, modules -> links -> layout -> locks -> emit, printer -> files, manifest

Every step before `emit` is finished for the whole program first. If one of them finds an error, nothing is emitted.

**Selection.** For an application the only export is `main`, under its declared name, and the caller selects nothing. For a library the caller gives a list of choices, in the order in which they appear in the manifest. A choice is an `ExportName { root, name }`, which must match one function, or the identity of an `Entry`, which selects one of several functions with the same name. A root can export a function of another module. Then the output of the root exports it again.

| Code | Message | Case |
| --- | --- | --- |
| JS_ROOT | Application emission uses the selected main entry | an application with a list of exports |
| JS_ROOT | Select concrete exported library entries | a library without one |
| JS_ROOT | Selected module is not a library root | no such module |
| JS_ROOT | Missing concrete function export N in M | the root exports no closed function N |
| JS_ROOT | Entry belongs to another checked program | no such entry |
| JS_NAME | Several concrete entries for export N | the name matches several functions |
| JS_NAME | Several selected entries export N | one module would export N twice |
| JS_NAME | Export then under a different name for safe dynamic import | the result of `import()` is a module object, and a promise calls its `then` |

The last two name the declaration of the function as the place. The others come from the options and have no place.

**What is emitted.** `Program` contains what any root can reach. The output contains what the selected exports reach, so a function that nobody selected needs no binding. `Reach` starts at the exports and reads each body once, in the order in which bodies are found. A body needs
1. the functions that it calls and the external functions that it calls;
2. functions inside its constants and inside the module constants that it reads;
3. the bodies of its closures;
4. all functions of a class that it turns into an interface value, because the table contains them, and the hooks for releasing that class;
5. the hooks for each release that is not plain, for the owned captures of each closure, and for the result of a task, including the types inside.

All operations of a body count, also those that control cannot reach. `emit` must not refer to anything else in another module; `Links` reports that as an internal error.

Something is **linked** if a module other than its own needs it. A hook is needed by the module that releases the type, because the type functions are not shared between modules. A module constant with parts is built once in its own module or again at each use (see the copy rules of `layout`). So the functions inside it count for both modules.

**Bindings.** Each external function that is used needs exactly one binding with the revision of its contract. Bindings for other functions are ignored. If an input or the result is a loan for change, the convention must be `Locations`. The evidence must be complete, inert and made for the selected thread. The first external function in the order of use that fails is reported at that use. A module that uses an external function imports it directly from the provider. The module that declares it is not involved.

| Message of JS_PROVIDER | Case |
| --- | --- |
| Duplicate binding for N | more than one |
| Expected a binding for N at R | none, or for another revision |
| Mutable operation requires a Locations binding for N | a loan for change with the convention `Values` |
| Missing P loading evidence for N | evidence for the other thread |
| Incomplete Node loading evidence for N | not inert, or a text without content |

**Locks.** `Reach` collects the first operation that creates or locks each type of `Mutex`. The operation is the place of the message.

| Code | Message | Case |
| --- | --- | --- |
| JS_PROVIDER | Synchronous mutex operations require the Node worker profile | output for the main thread |
| JS_PROVIDER | Worker mutex needs finite inline storage | a class that contains itself, or more than 128 types inside each other |
| JS_PROVIDER | Worker mutex cannot transfer a loan or an unresolved field | a field holds a loan |
| JS_PROVIDER | Worker mutex has no transferable layout for K | a text, a function, an interface or a resource |
| JS_LIMIT | Worker mutex payload exceeds the supported buffer size | more than 2^32 - 8 bytes |

**Output modules.** A module becomes a file if a selected export belongs to it or if it defines a function or a module constant that is needed. The files are `module0.mjs`, `module1.mjs` and so on in the order of the program.

**Link names.** The name that a module exports is data of the tree (`Export { binding, name }`), and importers use the same text. The name inside the module can differ. So modules can be printed in any order.

The names for the caller come first and are never changed. A linked function that its own module exports to the caller is imported under the first of these names. Any other linked function or constant is exported under its declared name. If the module exports something else under it, or if it is `then`, a number is added: `size_1`. Functions come before constants, both in the order of the program.

**For `emit`.** `project/emission` calls `emitModule` of `emit/module` for each output module. It returns the tree of the module or a diagnostic, and adds the runtime files that the module uses to `RuntimeFiles`.

| Query of `Links` | Answer |
| --- | --- |
| `modules.at(file)` | `OutputModule { module, path, functions, constants }`: what to define, in the order of the program |
| `instance(from, id)`, `constant(from, id)` | `ImportLink { specifier, name }`, or null if it is in the module `from` |
| `external(id)` | the `ImportLink` of the provider |
| `exports(file)` | rows `ExportLink { target, name }`. A target in the module becomes an `Export`. A function of another module becomes a `Reexport` of its `ImportLink`. |

**Result.** `JavaScriptEmission { project, diagnostic }`, where one is null. The caller is JavaScript and cannot test the class of a value, so this is not a union. `JavaScriptProject { files, runtime, profile, launcher, exports, bindings }` contains texts, numbers and lists only.

The manifest is `{ profile, launcher, entries, bindings }` with `entries` from `exports`. The rows of both lists have the fields of the file in its order. An export has `module`, `name`, `parameters` and `result`. A parameter or result is `Location` if it is a loan with an address, otherwise `Direct`. `Cell` no longer exists, because a caller outside always passes base and key. A binding has the module name and offset of its declaration, then the data of the caller.

**The caller copies the runtime.** `JavaScriptProject.runtime` lists the file names. `cli/publish.js` copies them from `dist/runtime` into `runtime/` of the output. A caller of the API does the same.

### The interface of the package

`src/index.ts` exports functions only. They take and return numbers, texts, truth values, and objects that an earlier function returned. The caller is JavaScript and knows nothing about ids or classes. A position that is not an unsigned number of 32 bits is a `RangeError` in the call that gets it, and nothing after `src/index.ts` checks that again. A position without a row gives a diagnostic or an unused binding, as described below.

| Function | Does |
| --- | --- |
| `createOptions(worker)` | `JavaScriptOptions` without a choice |
| `selectName(options, root, name)` | adds the function that this root exports under the name. `root` is the position of the module in the program. |
| `selectEntry(options, entry)` | adds an entry of the program by its position |
| `externals(program)` | the external functions that the program can reach: `ExternalSite { instance, source, start, name, locations, arity }`. `instance` and `source` are the package and the name of the module. `locations` says that the binding must have the convention `Locations`. `arity` is the number of arguments the function gets then: one for each input, one more for each loan for change, and one more if the result is one. |
| `providerFunction(specifier, symbol, locations)` | the function that implements an external one |
| `loadingEvidence(artifact, dependencyClosure, importOnlyRun, inert, worker)` | the evidence for it |
| `bindExternal(options, external, revision, target, evidence)` | adds a binding. `external` is a position in `externals(program)`. |
| `emitJavaScript(program, options)` | `JavaScriptEmission` |

Options are used for one program. A result contains only texts, numbers, truth values, null, and lists of them, so a caller can write it as JSON without a function for each field. `compiler/target.d.ts` declares all of it for TypeScript, and a test compares its functions with those of `src/index.ts`.

The files of the package that are not compiled:

| File | Owns |
| --- | --- |
| cli/driver.js | the arguments, the order of the steps, the exit code |
| cli/collect.js, project.js | making a project in rounds of questions and answers; one module, one binding, the limits of the command |
| cli/support.js, describe.js, links.js | the answer of the reader as calls of the frontend, and the table of links |
| cli/sources.js, package.js, files.js, libraries.js, npm.js | the answers for files on the disk: `tsonic.json`, the file of a module, installed Tsonic libraries, the question to the reader for npm |
| cli/report.js | the lines that say why a check or an emission has no result |
| cli/manifests.js | the files for contracts and providers, as data that is checked |
| cli/messages.js | an explanation for each code |
| cli/publish.js | writing the output: files, runtime, manifest. The folder appears complete or not at all. A build replaces the output of an earlier one. |
| runtime/node.json | the platform files that are approved for the compiler itself |
| scripts/build.mjs, target.mjs | building the package with the released compiler: `dist` has the compiled files, `cli`, and the runtime files in `dist/runtime` |
| scripts/target-sources.mjs | the files of this repository as input of a compiler: every `.ts` file in `src` in the order of its path, the external functions on text, and the files of the frontend that they import as `@folder/name` |
| scripts/compiler-project.mjs | the compiler as a project: the exported frontend, and this repository if it is wanted. All files are roots. |
| scripts/generate.mjs | emitting the compiler with its platform |
| scripts/build-frontend.mjs, check-frontend.mjs | the commands of [rebuild.md](../rebuild.md): the first uses the installed package, the second an emitted compiler |
| scripts/load-compiler.mjs | the functions of an emitted compiler, by its manifest |
| scripts/platform-files.mjs, verify-platform.mjs | comparing the platform files with `runtime/node.json`, and showing that loading them does nothing |
| scripts/check-dist.mjs | that `dist` belongs to the sources, before packing |

The command and the scripts make a project with `cli/collect.js`, as [command.md](command.md) describes. `cli/collect.js`, `cli/project.js` and `cli/report.js` get the functions of the compiler as an input, so they work with any generation of it. The compiler as a project selects the functions of `index.ts` of the frontend and of `src/index.ts`. Their bindings go to `./platform.mjs` with the declared name. `locations` and `arity` of each external function are compared with the function that the platform has.

A provider for an external function that the program does not reach is not an error, but its place has to be a declaration in the contracts. So a wrong offset is always reported.

## 6. Rules covered

JS_ROOT and JS_NAME in `exports` (R458, R459), JS_PROVIDER for bindings in `bindings` (R460, R461), JS_PROVIDER and JS_LIMIT for a `Mutex` in `locks`, JS_LIMIT for nested blocks, types and constants in `emit`. JS_OPERATION (R465) has no successor. `emit` handles every operation, and the compiler checks that no case is missing. Every `Call` in a program has a closed target. A call through an interface that no class has gets the name `member_N` in the table, and it never runs because no value of the interface can exist.

## 7. Tests

1. **Printer, by structure.** Printed text is parsed by an independent parser and compared with the tree. The trees are generated, with every expression in every operand position.
2. **Printer, by value.** Generated arithmetic is evaluated by Node and by the test.
3. **Names.** Reserved words, invalid identifiers, roots of intrinsics, two blocks in a row, nested blocks, wanted names that look like generated ones or temporaries, an arrow that refers to a later binding of an enclosing block.
   **Shared statements.** Blocks at several depths that end with random `Tail` rows, compared with the same blocks with copies of the statements.
4. **Runtime.** Each file directly in Node, including two threads for `mutex` and `shared-worker`.
5. **Catalog.** Equal to the exports of the files.
6. **Project.** Programs built by hand, each with only what the rule is about: every message of section 5, what is reached and what is not, link names that collide, exports of another module, and the manifest. The files are loaded in Node.
7. **Whole programs.** The other tests in `test/*.test.mjs` use the command and run its output.
8. **Cases of the language.** `test/cases.test.mjs` runs the cases with calls of `test/cases` in the frontend ([design](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/12-cases.md)) that its `agreed.txt` lists. It reads the files beside the installed `@tsonic/host`. A second test exports every function of the accepted cases, also of those without calls, emits what the frontend still accepts and parses the result. The only diagnostics it allows are those of the exports and of a `Mutex` outside of a worker.
9. **Waiting.** `test/waiting.test.mjs` runs programs with tasks and sequences and closes them at each point where they wait.
10. **Comparison with 0.2.0.** The same programs with the released compiler, recorded once. [comparison.md](comparison.md) describes the corpus, the tool and the rule behind each older test.
11. **Size and speed.** `test/cost.test.mjs` runs the loops of [test/cost](../../test/cost/README.md) and compares their results with handwritten functions. The README there has the measured times, also of the compiler on its own source.

The tests of whole programs include these observations in the same files as their shorter examples.

| Test | What it checks |
| --- | --- |
| `test/numeric.test.mjs` | Each ordered pair of signed bytes and each pair of unsigned bytes goes through five live operations. Exact integers give the result or the expected fault. |
| `test/sharing.test.mjs` | A module constant crossing a method call obeys the same sharing rules as a direct return. |
| `test/exports.test.mjs` | Changing the order of two dependencies with the same local names preserves the selected exports and their values. |
| `test/suspension.test.mjs` | At every yield and awaited failure in a bounded loop the trace records only entered scopes, with each finalizer and release in order. |

## 8. Open, and differences from 0.2.0

1. There are no source maps. A statement could carry the position it came from.
2. `Repeat` prints as `while` if it has no step, otherwise as `for`. If a step needs several statements, `emit` puts the body in a labelled `Group`.

Differences from 0.2.0 that are intended. The comparison of both compilers names them, and any other difference is a defect.

1. If a release or a finalizer fails while a task or a sequence is closed, no handler around the suspension catches the error. In 0.2.0 the handler ran, the body went on to its next `await`, and what it still owned was not released.
2. The numbers of the output modules follow the order of the modules in the program, which is the order of their names. 0.2.0 had another order. A caller finds the module of a function in the manifest.
3. 0.2.0 had a third convention for a `mut` parameter, `Cell`: an array with one element. Such a parameter is `Location` now, or `Direct` if the function changes the object and never puts another one in its place.
4. An object that is fixed by the rules for a copy ([layout and emit](layout-and-emit.md), **Copy**) can be shared with the caller instead of copied, also if it comes from a module constant. A `readonly` field with a changeable object in it does not make an object fixed. So two results can be the same object. If the caller changes a `readonly` field of it, the program sees that. The [handbook](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/embedding.md#ownership) says that a caller must not.
