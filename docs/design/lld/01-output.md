# 1. Output

How the output is described as data, printed, named and put into files. The parts [2](02-values.md) to [5](05-tasks-and-threads.md) say what each form of the language becomes.

    Program -> exports and reach -> layout -> links and entry checks -> emit -> tree -> printer -> text
    project runs these steps and gives the files and the manifest

Another backend repeats the folders. It has its own tree and printer, because those describe its target language.

## 1. Directory structure

### Modules

Within a layer each module owns the files directly in its folder. The table follows the dependency order of section 9 of the frontend HLD. Its import column names the allowed direct dependencies between modules of this repository, including type imports and re-exports. A reference across a module boundary uses a public file. Public file names are relative to their row. The compiler primitives and checked-program types available from the frontend are restricted separately in section 2. No file or module imports in a cycle.

| Module | Owns | May import | Folder | Public files | Part | Tests |
| --- | --- | --- | --- | --- | --- | --- |
| `tree` | JavaScript data, names, marks and precedence | — | `src/tree` | `binding.ts`, `block.ts`, `expression.ts`, `intrinsic.ts`, `literal.ts`, `mark.ts`, `module.ts`, `operator.ts`, `precedence.ts`, `routine.ts`, `rows.ts`, `run.ts`, `statement.ts`, `tree.ts` | 1 | `test/printer` |
| `arrays` | array storage and byte access | — | `src/runtime/arrays` | `array.mjs`, `bytes.mjs` | 2 | `test/runtime/arrays` |
| `numbers` | target rounding and exponentiation | — | `src/runtime/numbers` | `power.mjs`, `round.mjs` | 2 | `test/runtime/numbers` |
| `async` | library failures crossing promises, iteration and task execution | — | `src/runtime/async` | `iterable.mjs`, `library.mjs`, `promise.mjs`, `sequence.mjs`, `task.mjs` | 5 | `test/runtime/async` |
| `runtime` | runtime names, dependency closure, faults, text and shared resources | — | `src/runtime` | `atomic.mjs`, `catalog.ts`, `fault.mjs`, `files.ts`, `map.mjs`, `mutex-worker.mjs`, `mutex.mjs`, `pattern-text.mjs`, `pattern.mjs`, `position.mjs`, `release.mjs`, `shared-worker.mjs`, `shared.mjs`, `slice.mjs`, `text.mjs` | 1 | `test/runtime` |
| `printer` | rendering JavaScript and recording source positions | `tree` | `src/printer` | `module.ts` | 1, 9 | `test/printer` |
| `model` | shapes, places and memory offsets of values | — | `src/layout/model` | `memory.ts`, `place.ts`, `shape.ts`, `union.ts`, `view.ts` | 2 | `test/layout/model` |
| `loans` | JavaScript addresses and keys for loans of the checked program | `model` | `src/layout/loans` | `addresses.ts`, `place.ts` | 3 | `test/layout/loans` |
| `layout` | constant identity, shared owner counts and the combined layout | `loans`, `model` | `src/layout` | `counts.ts`, `layout.ts` | 2, 3 | `test/layout` |
| `selection` | entry visibility, reach, module names and native links | `layout`, `model`, `tree` | `src/selection` | `conversion.ts`, `diagnostic.ts`, `entries.ts`, `exports.ts`, `library.ts`, `links.ts`, `modules.ts`, `options.ts`, `owners.ts` | 1 | `test/selection` |
| `frame` | tree construction state and bindings of referenced modules | `layout`, `loans`, `model`, `runtime`, `selection`, `tree` | `src/emit/frame` | `closed.ts`, `expression.ts`, `frame.ts`, `link.ts`, `source.ts` | 4 | `test/emit/frame` |
| `values` | literal values, places, views and primitive operations | `frame`, `layout`, `loans`, `model`, `runtime`, `tree` | `src/emit/values` | `array.ts`, `constant.ts`, `lock.ts`, `number.ts`, `place.ts`, `shared.ts`, `union.ts`, `view.ts` | 2 | `test/emit/values` |
| `releases` | release lists, flags, handlers and recursive unwinding | `frame`, `layout`, `model`, `runtime`, `tree`, `values` | `src/emit/releases` | `flags.ts`, `handler.ts`, `release.ts`, `unwind.ts` | 3 | `test/emit/releases` |
| `adapters` | typed factories, interface tables, memory and library conversions | `frame`, `layout`, `model`, `releases`, `runtime`, `selection`, `tree`, `values` | `src/emit/adapters` | `helper.ts` | 2, 4 | `test/emit/adapters` |
| `slots` | slot storage, declaration blocks and assignment destinations | `adapters`, `frame`, `layout`, `loans`, `model`, `tree`, `values` | `src/emit/slots` | `homes.ts`, `plan.ts`, `result.ts`, `variable.ts` | 3, 4 | `test/emit/slots` |
| `operations` | calls, collections, construction, computation and transfer | `adapters`, `frame`, `loans`, `model`, `releases`, `runtime`, `slots`, `tree`, `values` | `src/emit/operations` | `build.ts`, `call.ts`, `closure.ts`, `compute.ts`, `parts.ts`, `transfer.ts` | 4 | `test/emit/operations` |
| `control` | branching, completion and suspension of scopes | `frame`, `releases`, `runtime`, `slots`, `tree`, `values` | `src/emit/control` | `closing.ts`, `control.ts`, `part.ts`, `scope.ts`, `suspend.ts` | 4, 5 | `test/emit/control` |
| `emit` | ordering operations within a body and assembling one output module | `adapters`, `control`, `frame`, `layout`, `operations`, `runtime`, `selection`, `slots`, `tree`, `values` | `src/emit` | `module.ts` | 4 | `test/emit` |
| `project` | execution order, files, manifest and startup | `emit`, `layout`, `model`, `printer`, `runtime`, `selection` | `src/project` | `emission.ts`, `manifest.ts` | 1 | `test/project` |
| `api` | entry points available to a caller of the backend | `model`, `project`, `selection`, `tree` | `src` | `index.ts` | 1 | `test/project` |
| `libraries` | discovery and descriptions of installed libraries | — | `libraries` | `describe.mjs`, `find.mjs`, `homes.mjs`, `package.mjs` | 6 | `test/libraries` |
| `command` | target options, command execution and package reader bindings | `api`, `libraries`, `project`, `selection` | `command` | `main.ts`, `reader.mjs`, `steps.mjs`, `support.mjs` | 7 | `test/command` |
| `declarations` | JavaScript caller declarations for the compiler package | — | `compiler` | `target.d.ts` | 1 | `test/project` |
| `platform` | approved platform file identities for the self build | — | `runtime` | `node.json` | 1 | `test/architecture` |
| `inputs` | source discovery and checks on native platform inputs | — | `scripts/platform` | `files.mjs`, `inputs.mjs`, `target-sources.mjs`, `verify.mjs` | 1 | `test/architecture` |
| `build` | bootstrap, command, reader, project writing and release archives | `command`, `inputs`, `libraries` | `scripts` | `build.mjs`, `check-dist.mjs`, `project.mjs`, `release.mjs` | 1 | `test/architecture` |
| `compiler` | self compilation, loading and independent reproduction | `build`, `inputs` | `scripts/compiler` | `build-frontend.mjs`, `check-frontend.mjs`, `generate.mjs`, `load-compiler.mjs` | 1 | `test/architecture` |
| `audio` | audio operations and re-exported entry points | — | `examples/audio` | `audio.ts`, `levels.ts`, `mix.ts`, `ramp.ts`, `selector.ts` | 8 | `test/examples` |
| `geometry` | geometric values and transformations | — | `examples/geometry` | `geometry.ts`, `points.ts`, `transform.ts` | 8 | `test/examples` |
| `resources` | retained state, guards and ownership in application code | — | `examples/resources` | `account.ts`, `meter.ts`, `readings.ts`, `reservation.ts`, `session.ts` | 8 | `test/examples` |
| `application` | executable entry and update of a pixel | — | `examples/application` | `main.ts`, `tick.ts` | 8 | `test/examples` |
| `examples` | collections, measured values and sequences | — | `examples` | `column.ts`, `measurement.ts`, `reader.ts`, `series.ts` | 8 | `test/examples` |

The build installs runtime modules by their unique file name in one `runtime/` beside emitted code. Grouping their sources leaves the specifiers and installed paths intact. The same file lookup supplies a self-build and an application. Module folders under `examples` group the sources presented to a project. Each project retains its own local module names.

Each file has at most 600 lines, preferably 500. Each folder has at most 20 directly contained units, preferably 15. Companions such as `x.ts`, `x.mjs`, `x.rules.json` and `x.out` count once. Subfolders do not count. Divide by subject. Three or more names starting with one word take that word as a folder and drop it from the names. A folder for a single file needs a package or import name that requires it. Normally there are at most four levels below `src` or `test`. The names `internal`, `misc`, `common` and `helpers` do not specify a subject. Only test tools may use `support`.

### Files by module

This is the complete list of the files outside of `test`. The files of `test` are in [part 8](08-tests.md#1-files). `test/structure.test.mjs` compares both with the disk in both directions. A file is added, moved or renamed here first. A file that is planned is marked `(not written yet)`; the mark goes away in the commit that adds the file.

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
        mark.ts               a place in the source file
        rows.ts               rows of one type with lists of them
        run.ts                a list in the pool of one row type
        statement.ts          statements
        tree.ts               one output module
      printer/                the only place that produces text
        code.ts               expressions, statements and functions
        mapping.ts            the mappings of a source map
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
        pattern-text.mjs
        pattern.mjs
        mutex-worker.mjs
        mutex.mjs
        position.mjs
        promise.mjs
        power.mjs
        release.mjs
        round.mjs
        sequence.mjs
        iterable.mjs
        slice.mjs
        text.mjs
        array.mjs
        shared-worker.mjs
        shared.mjs
        task.mjs
      layout/                 how values and loans are represented
        fixed.ts              types whose objects never change
        key.ts                what is known about the key of an address
        layout.ts             the answers of all files
        loan-edges.ts         which edges between loans count here, and their keys
        loan-forms.ts         which loans need an address, and which key reaches them
        loan-place.ts         what a slot of a loan stands for
        loan.ts               the answers about loans
        memory.ts             the size of a type in shared memory
        place.ts              steps and types of a place
        shape.ts              the form of each closed type
        counts.ts             how the owners of a `Shared` are counted
        union.ts              the tag of each arm
        view.ts               the names in an interface value
      selection/              what is emitted, into which file, under which name
        diagnostic.ts         why a program cannot be emitted
        entries.ts            whether code outside can call them
        exports.ts            the functions that the caller can use
        conversion.ts         what happens to a value between the program and a library
        library.ts            how the output reaches functions without a body, and plain data
        native.ts             the conversions of native files, from their types
        links.ts              names between modules
        modules.ts            which module becomes which file
        owners.ts             whether JavaScript can do what a class of a library asks for
        options.ts            what the caller selects
      emit/                   from operations to the tree
        array.ts              arrays and lists from elements, and with zeros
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
        closed.ts             the program and the answers about its types
        convert.ts            a value on its way into a library or out of it
        helper.ts             functions for one type
        handler.ts            the `try` of a scope with its handler, and releases in place
        homes.ts              which variable a slot has, and where it is declared
        levels.ts             blocks and `try` blocks as one tree
        library.ts            a function of a library, and an object of plain data
        link.ts               bindings for what a module refers to
        list.ts               the operations of a list
        parts.ts              a value that is taken apart: an object, an array, a list, and the halves of a split
        map.ts                the operations of a map and a set
        pattern.ts            patterns and matches
        slice.ts              a slice of the whole, of a part and of what is before or after a position
        literal.ts            which objects are written as one literal
        lock.ts               the calls for an `Atomic`, a `Mutex` and a guard
        memory.ts             load and store in shared memory
        module.ts             one output module
        number.ts             arithmetic, comparison, conversion
        part.ts               a complete block with the values that it ends with
        place.ts              places and addresses
        plan.ts               what is known about a body before it is written
        release.ts            a list of releases as statements
        result.ts             the way from an operation to the slot of its result
        scope.ts              which releases belong to each way out, and the numbers that say it
        shared.ts             the operations of `Shared` and `Weak`
        source.ts             the body that is translated and the answers about it
        storage.ts            where the slots of a body are
        suspend.ts            tasks and sequences
        table.ts              the constructor of the interface values of a class, with its table
        tails.ts              lists of releases as statements that several exits share
        text.ts               the operations of a text and of a position
        transfer.ts           moves, copies, loans, stores
        unwind.ts             the function that releases a type, also one whose values can own each other
        union.ts              which arm is active, and a value in a wider union
        unknown.ts            the operations of an `Unknown`
        variable.ts           the declarations before an operation or a `try`
        view.ts               interface values
      project/                from modules to files
        start.ts              the text of `start.mjs`
        emission.ts           the order of the steps, and the result
        files.ts              a generated file
        manifest.ts           `manifest.json`
    libraries/                reading npm packages, beside src
      choices.mjs             the types that a class with type parameters is described for
      describe.mjs            the answer to the shared compiler
      find.mjs                from a name to an installed package
      forms.mjs               the form of a type in each direction
      generics.mjs            what a type parameter stands for
      homes.mjs               the module that a type belongs to, names, ids
      inputs.mjs              the places of the inputs of a signature
      origins.mjs             which inputs a result can come from
      package.mjs             the package that a file belongs to, and its identity
      program.mjs             the program of TypeScript for the packages
      signatures.mjs          the calls of a function with several signatures
      types.mjs               what TypeScript has no function for
    command/                  the command `tsonic-js`
      create.ts               the files of `new`
      describe.ts             the steps of the reader as calls of `Answer`
      links.ts                the steps of the reader as calls of the backend, and the links of native files
      main.ts                 makes the target, runs the command, ends with its code
      manifest.ts             the text of `manifest.json`
      maps.ts                 the text of a source map
      reader.mjs              npm and Node: packages, the reader, native files
      reader.rules.json       the rules of these functions
      reader.ts               the functions of `reader.mjs`
      settings.ts             the fields of `js` in `tsonic.json`
      steps.mjs               an answer of the reader and its links as steps
      support.mjs             the limits of the reader
      target.ts               the class `JavaScript`, which implements `Target`
    compiler/
      target.d.ts             the declarations of what `src/index.ts` exports, for a caller in JavaScript
    runtime/
      node.json               the platform files that are approved for the compiler itself
    scripts/                  building with the released compiler
      build-frontend.mjs      builds the frontend with the installed package
      build.mjs               builds `dist`
      check-dist.mjs          that `dist` was built from these files
      check-frontend.mjs      builds the frontend with an emitted compiler
      command-package.mjs     the sources of the command: as a list, and as one package
      compiler-project.mjs    the compiler as a project
      first-command.mjs       the first build of the command
      generate.mjs            emits the compiler with its platform
      inputs.mjs              the files that the build reads
      join.mjs                several modules joined into one file
      load-compiler.mjs       the functions of an emitted compiler, by its manifest
      pattern-reader.mjs      builds `runtime/reader.mjs`
      platform-files.mjs      compares the platform files with `runtime/node.json`
      project.mjs             a project of files that a script knows, its check, and writing an output
      release.mjs             the archives of a release and their check
      target-sources.mjs      the files of this repository as input of a compiler
      target.mjs              the form in which the released compiler takes the functions on text
      verify-platform.mjs     shows that loading the platform files does nothing
    examples/                 programs in Tsonic that the tests run
    test/                     [part 8]

Imports of `src/platform/format.ts` are external functions on text. `scripts/target-sources.mjs` describes them; there is no such file.

`examples` and `test` have no files here, so the list allows any file in them. No file has more than 600 lines, also none of the tests; 500 are preferred. A file is split where it has two subjects.

## 2. Imports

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

`Program` stands for the folders `program` and `core`, and for what their rows refer to: `types`, `names/standard`, `source/project`, `source/external`, `source/facts` and `syntax/operators`. `base` and `platform` come with it. `index.ts` is after all folders. `test/structure.test.mjs` checks the order, the circles, the length and the inputs of functions, and that nothing is declared without a use. It gets the rules from the frontend, so another backend uses the same ones.

`tree` and `printer` do not know the language Tsonic. They could print any JavaScript that the tree can express.

`layout` imports `Program` and nothing from `emit`. In `emit`, `body` knows the other files, and they know `frame`, `place` and `link`.

`libraries` imports nothing from `src`, and `src` nothing from it. `command` is the only folder that knows both.

## 3. What is read from Program

An answer that is the same for every backend is given by the shared compiler. No file here repeats one.

The frontend numbers all bodies and slots (`BodyList`, `SlotSpace`), lists the operations of a body as they are written (`written`), numbers its blocks (`Outline`) and finds what the exports need (`Reach`). They are in `@program`, because every target asks the same ([part 0](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/00-core-and-program.md), section 7).

| Question | Answer in Program | Read by |
| --- | --- | --- |
| functions, closures, their inputs, results, slots | `instances`, `closures`, signatures | `emit/body`, `emit/source` |
| operations and blocks, in their order | core, `written`, `Outline` | `emit` |
| one number for each body and slot | `BodyList`, `SlotSpace` | `layout`, `emit/source` |
| fields of a class or a record, arms of a union, elements | `classLayout`, `recordLayout`, `fields`, types | `layout/shape`, `layout/union`, `emit/helper` |
| whether a value can be copied | `copies` | `emit/helper` |
| what a release does | `cleanup`, `cleanups` | `emit/release` |
| which types have something to release, and which can own each other | `Releasing` | `layout/layout`, `emit/release`, `@program/releases` |
| when what is released | the exits, `continuations`, the flags | `@program/releases`, `@program/exits`, `emit/flags` |
| what can fail | `fails` | `emit/number`, `emit/compute` |
| which temporaries can be written at their use, and which operations are left out | `Nesting` with `spares` | `emit/source` |
| from where a loan can come and what is done through it | `LoanFlow` | `layout/loan-edges`, `layout/loan-forms` |
| functions behind an interface | `deliveries` | `layout/view`, `emit/table` |
| external operations | `externals` with ids | `selection/library` |
| module constants and their values | `moduleConstants`, `constants` | `emit/constant`, `selection/links` |
| what an export needs | `Reach` | `project/emission` |
| what the caller can select | `main`, `entries` | `selection/exports` |
| places in the source | `siteOf`, `site` | wherever a program is refused, `emit/source` |

## 4. Tree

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
| module.ts | `ModuleItem`: `Import`, `Export`, `Reexport`, `FunctionItem { binding, form, routine }`, `ConstantItem`, `StartItem { value }` for what runs when the module is loaded: the prototype of a constructor |
| mark.ts | `Mark { line, column }`, the place in the source of a statement or an expression, and `RowMarks`, the marks of all rows of a table ([part 9](09-source-maps.md#2-marks)) |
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
| `Create` | an intrinsic, a binding or a member of one, inputs |
| `Unary` | operator, operand |
| `Binary` | operator, left, right. `&&`, `\|\|` and `??` are operators. |
| `Choice` | test, yes, no |
| `Assign` | target, value |
| `Sequence` | items |
| `ArrayBuild` | items |
| `ObjectBuild` | fields as a run of `FieldValue { name, value }` |
| `Arrow` | routine, and whether its last parameter takes the rest of the inputs. It has no form, so a generator arrow cannot be expressed. |
| `Anonymous` | form, routine: a function expression, used to start a generator in place |
| `YieldValue` | value or null |
| `Spread` | value: its elements as inputs of a call |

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
| `DoWhile` | label or null, body, test |
| `Break`, `Continue` | label or null |
| `Protect` | body, exit: `Caught { binding or null, handler, finalizer or null }` or `Finalized { finalizer }` |
| `Group` | label or null, body |
| `Tail` | statement, rest: a statement and the one after it, which can be a `Tail` again. The ends of several blocks can be the same row. Neither of them declares a binding. |

The exits of `Protect` are types of their own, so an empty one cannot be expressed.

**Bindings, not names.** `emit` creates a binding with the name that the programmer wrote, or `null` for a temporary. It refers to the binding by its id. It never builds a name, checks for a conflict or looks for a free prefix.

## 5. Printer

The only code that produces JavaScript text.

    export function printModule(tree: Tree): PrintedModule        // the text and its mappings

| File | Owns |
| --- | --- |
| writer.ts | the growing text, line breaks and indentation. Text is appended once; no string is built and then indented again. |
| names.ts | the final name of each binding |
| words.ts | reserved words, valid identifiers, quoting |
| repeats.ts | for each `Tail` the depth at which it was printed last, and a text for it and some statements after it if it was printed twice at this depth |
| numbers.ts | text of numeric literals |
| strength.ts | where parentheses are needed |
| code.ts | expressions, statements and functions. They contain each other, so they are one class; everything that does not recurse is in the files above. |
| mapping.ts | the mappings of a module, from the marks of the tree ([part 9](09-source-maps.md)) |
| module.ts | imports, items, exports |

**Statements that several blocks share.** A `Tail` is one row of the tree, however many blocks end with it. A binding has one name as long as it is visible, and a `Tail` declares none, so its text depends only on the depth. The first time it is printed like every other statement. The second time at the same depth its text is kept. Each later time this text is joined with the one of the statements after it, up to 64 statements, and appended as one piece. So N exits that release up to N owners need N rows and N texts, and for the output, which grows with the square of N, only pieces of 64 statements are appended.

**Parentheses.** Printed only where they are needed. Special cases of the JavaScript grammar: a statement that begins with `{` or `function`, an arrow body that begins with `{`, `??` beside `&&` or `||`, a negative left operand of `**`, a number before a dot, `yield` and assignment as operands.

**Members.** `object.name` if the name is a valid identifier name, otherwise `object["name"]`. In an object literal the field `__proto__` is written `["__proto__"]`, because the plain form sets the prototype.

**Depth.** Printing recurses over the tree. `emit` bounds the depth of what it builds: blocks, expressions and constants ([high-level design, section 5](../HLD.md#5-limits-and-refusals)). A left chain of binary operators, members and calls is printed by a loop.

## 6. Names

**Names.** The wanted name is kept if it is a valid identifier, is not the root of an intrinsic and is not used by another binding that is visible at that point. If it is only taken, a number is added: `value_1`. If it is not a valid identifier, the binding gets a generated name like a temporary: `$1`, `$2`.

All names of a scope are given when the scope is entered: first the module, then the parameters of a function, then every block with all its declarations. An arrow can refer to a binding that is declared later in an enclosing block, so that binding has its name before the arrow is printed and no inner binding can take it. When a block ends, its names are free again, so two loops one after the other can both use `i`. The result depends only on the tree.

**Output modules and link names**

**Output modules.** A module becomes a file if a selected export belongs to it or if it defines a function or a module constant that is needed. The files are `module0.mjs`, `module1.mjs` and so on in the order of the program.

**Link names.** The name that a module exports is data of the tree (`Export { binding, name }`), and importers use the same text. The name inside the module can differ. So modules can be printed in any order.

The names for the caller come first and are never changed. A linked function that its own module exports to the caller is imported under the first of these names. Any other linked function or constant is exported under its declared name. A constant of a class has the name of the class in front of it, also inside its module: `Math_PI`. If the module exports something else under it, or if it is `then`, a number is added: `size_1`. Functions come before constants, both in the order of the program.

`site`, the constant with package and path for faults, exists if the module contains a check.

## 7. Runtime

Real `.mjs` files with their own tests, copied into the output if they are used. A runtime file knows no Tsonic type.

| File | Functions | Needs |
| --- | --- | --- |
| fault.mjs | `divisor`, `overflow`, `shift`, `conversion`, `bounds`, `foreign`, `order`, `separator`, `missing`, `group`, `reentry` `(operation, site, start, end)`, and `uncopied()` for a mistake in the output: the failures of the language. A language failure throws an `Error` with the specified message, `category`, operation and source span. Node reports an uncaught one with the line `Error: <text>` and exits with status 1. Platform errors keep their own names. | |
| round.mjs | `round32(value)`: exact `bigint` to `float32` | |
| power.mjs | `power`, `powerWide`, `exactPower`, `exactPowerWide` `(base, exponent)`: `**` of an integer up to 32 bits and of one with 64 bits, wrapping and exact | |
| array.mjs | `change(array, positions, values)`: puts the values into the array and returns it, for a constant array that is mostly zero. `cutList(list, count, release)`: releases the elements from `count` on, the last one first, also after an error. `resizeList(list, count, value, copy, release)`. `gaps(list, positions)`: a new array with the elements at these positions, as far as the list has them. `leaveOut(list, positions)`: closes the gaps of these elements in the list itself, in one pass, and returns it. | |
| task.mjs | `startTask(frame, release)`: a task with `take(consumer)` and `close()` | |
| atomic.mjs | `createAtomic(Kind, value)` | |
| mutex.mjs | `createMutex(value)`, `lock(mutex, operation, site, start, end)`, `unlock(guard)`: a mutex that stays in one thread | fault |
| mutex-worker.mjs | `createMutexAcross(size, store, value)`, `lockAcross(mutex, load, operation, site, start, end)`, `unlockAcross(guard, store)`: a mutex in shared memory | fault |
| shared.mjs | `share(value)`, `retain(handle)`, `upgrade(handle)`, `leave(handle)`: owners on one thread, counted by a number | |
| shared-worker.mjs | `shareAcross`, `retainAcross`, `upgradeAcross`, `leaveAcross`: owners in several threads, counted by a `bigint` in shared memory. `keepLocal(handle)` marks a handle that cannot be posted. | |
| release.mjs | `unwind(step, value)`: releases a value whose parts can own values of its type; `unwindClosure()`: the function `release` of a closure of such a type ([part 3](03-loans-and-releases.md#9-deep-structures)) | |
| bytes.mjs | a list of `uint8` as `{ data, count }`: `makeBytes(data)`, `addByte`, `popByte`, `removeByte`, `clearBytes`, `dropBytes(list, count)` for the first bytes, `reserveBytes`, `resizeBytes`, and for a library `copyPart(data, start, end)` and `bytesFrom(data)`, and `copyNumbers(data, start, end)` and `bytesOfNumbers(list)` where it has a list of a type parameter. For a native file `plainBytes(data)`, `takeBytes(data)` and `viewOf(data, start, end)`, which copy nothing. | |
| slice.mjs | `checkPart(count, from, to, …)`, `exchange(data, start, count, first, second, …)`: two elements of a part change places, `elementsOf(part)`: an array with them, which is the array itself if the part has all of them, `joinPart(part, separator)`, `partOf(data)`: the part with all elements | fault |
| map.mjs | `entry(map, key, …)`, `get(map, key)`, `put(map, key, value, release)`, `replace(map, key, value)`, `take(map, key)`, `include(set, key)`, `clearMap(map, release)`, `spreadMap(map, step, work)`, and for a loop `first(map)`, `following(cursor)` | fault |
| pattern.mjs | `test(pattern, text)`, `search(pattern, text, from)`, `matches(pattern, text)`, `swap`, `swapAll`, `rewrite`, `rewriteAll` `(text, pattern, by)`, `divide(text, pattern)`, `matchStart(match)`, `matchEnd(match)`, `groupText`, `groupStart`, `groupEnd` `(match, number, …)`, `namedText`, `namedStart`, `namedEnd` `(match, name, …)` | position |
| pattern-text.mjs | `createPattern(text, flags)` | reader |
| reader.mjs | `readPattern(text)`, `readMistake(flags)`: the reader of the frontend. Each gives a mistake or null. It is made when this repository is built ([part 4](04-functions.md#13-regular-expressions)). | |
| text.mjs | `compareText`, `countCharacters`, `countBytes`, `trimText`, `splitText`, `encodeText`, `decodeText`, `textOfCode`, `showDouble`, `showSingle`, `readInteger`, `readWide`, `readDouble`, `readSingle` | fault |
| position.mjs | `startOf`, `endOf`, `placeIn`, `placeAt`, `findText`, `findLast`, `afterText`, `codeAt`, `nextPlace`, `previousPlace`, `sliceText` | fault |
| library.mjs | `textFrom(value)`, `errorFrom(value)`; for an `Unknown`: `foundUnknown(value, tag)`, `readText`, `readTruth`, `readWhole`, `readWideWhole`, `readFloat`; for a converted function `keepRelease(made, value)` | |
| promise.mjs | `awaitPromise(promise, receive, release)`, `promiseOf(start, give)` | library |
| iterable.mjs | `sequenceFrom(iterable, receive, release)`, `sequenceTo(sequence, give)`, `itemsOf(sequence, change)` | promise, sequence |
| sequence.mjs | `startSequence(frame, release)`, `Item` | |

`…` stands for `operation, site, start, end`, as in `fault.mjs`. `emit/unknown` uses the readers for an `Unknown` ([part 5](05-tasks-and-threads.md#8-async-sequences)).

`leave` answers whether this was the last owner. The caller then takes the value out of the handle and releases it, because only generated code knows how.

`catalog.ts` lists every function as a constant `RuntimeFunction { file, name }`, and for each file the files it needs. `emit` can only call what is in the list. A test compares the list with the exports of the files.

**Code that depends on a type** is not runtime. Copying, releasing and storing a type in shared memory are functions that `layout` describes and `emit` builds as trees, once per type and module. `mutex-worker.mjs` gets the load and store functions of the type as inputs. Each is called as `load(view, offset)` and `store(view, offset, value)`.

**The caller copies the runtime.** `JavaScriptProject.runtime` lists the file names. The command copies them from `dist/runtime` into `runtime/` of the output. A caller of the API does the same.

## 8. Selection

`selection` answers everything that `emit` has to know about other modules. `project` runs the steps and collects the files.

| File | Owns | Excludes |
| --- | --- | --- |
| selection/options.ts | what the caller selects, one choice after the other: exports, links, main thread or worker | whether the selection is valid |
| selection/diagnostic.ts | the codes, and `InternalError`. The form of a refusal and its place are `Refusal` and `siteOf` of the shared compiler ([part 24](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/24-native-targets.md#13-a-refusal-of-a-target)). | |
| selection/exports.ts | the functions that the caller can use and their exported names; codes JS_ROOT and JS_NAME | names between modules |
| selection/entries.ts | whether the types of an exported function can be used from outside; code JS_ENTRY | which functions are exported |
| selection/conversion.ts | the conversions, and where each one ends | what they do in the output |
| selection/library.ts | a function without a body and the export that implements it, with the form of the call; the fields of plain data; code JS_PROVIDER | loading or running it, and which state the library has |
| selection/modules.ts | which source module becomes which output file, and what is defined in it | |
| selection/owners.ts | whether JavaScript can do what a class of the category `owner` asks for ([part 6](06-libraries.md#8-native-files)); code JS_PROVIDER | whether the class is stated correctly: the frontend |
| selection/links.ts | the names under which modules export to each other and to the caller | names inside a module, which the printer chooses |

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
| JS_ENTRY | Code outside cannot tell the members of T apart | an input or the result has a union whose members look the same, such as `int32 \| float64` or two record types |

The last three name the declaration of the function as the place. The others come from the options and have no place.

**Entries.** Code outside builds the values of an input and reads the result. It cannot say which member of `{ x: int32 } | { x: float64 }` an object is, and it does not know the numbers with which the output says so. So an exported function whose types show such a union is refused. A union is seen directly, in the fields of a record, in the elements of an array, a list or a map, in a `Task` or a sequence, and in the inputs and the result of a function type. It is not seen inside a class, a `Shared` or a `Mutex`: the caller only passes on an object that the program has made.

**What is emitted.** `Program` contains what any root can reach. The output contains what the selected exports reach, so a function that nobody selected needs no link. `Reach` of the frontend, which gets the exports, starts there and reads each body once, in the order in which bodies are found. A body needs
1. the functions that it calls and the external functions that it calls;
2. functions inside its constants and inside the module constants that it reads;
3. the bodies of its closures;
4. all functions of a class that it turns into an interface value, because the table contains them, and the hooks for releasing that class;
5. the hooks for each release that is not plain, for the owned captures of each closure, and for the result of a task, including the types inside.

All operations of a body count, also those that control cannot reach. `emit` must not refer to anything else in another module; `Links` reports that as an internal error.

Something is **linked** if a module other than its own needs it. A hook is needed by the module that releases the type, because the type functions are not shared between modules. A module constant with parts is built once in its own module or again at each use (see the copy rules of `layout`). So the functions inside it count for both modules.

**Functions without a body.** Each one that is used needs exactly one link with its id. Links for other functions are ignored. The caller gives a link in rows: first the function, then its conversions. Plain data has rows too: first the class, then its fields, each with its conversion.

| Form of a link | Call | Conversions |
| --- | --- | --- |
| `native` | a function of a native file, `f(a, b)`. A loan for change is a base and a key. | none from the caller: `selection/native` makes them from the types ([part 6](06-libraries.md#values-of-a-native-file)) |
| `function` | `f(a, b)` | one for each input, one for the result |
| `native new` | `new C(a, b)` for a class of a native file | none |
| `new` | `new C(a, b)` | one for each input, one for the result |
| `read` | `f`, a value that is read at each call | one for the result |
| `write` | `m.f = a` | one for the input, one for the result, which is nothing |
| `base` | none: the result is the object itself | one for the result |
| `make` | none: the output makes the object of a class of plain data | none |

| Access | Import | Reference |
| --- | --- | --- |
| `named` | `import { f } from "m"`, also with `default` for `f` | `f` |
| `member` | `import m from "m"` | `m.f` |
| `object` | none | `a.f`, where `a` is the first input. It has no conversion, and the inputs behind it are those of the call. |

A static function has a second name behind the access: the class is reached as above, and the function is a member of it.

| Conversion | Parts | Meaning ([part 6](06-libraries.md#7-links-and-calls)) |
| --- | ---: | --- |
| `same` | 0 | the value, also one whose type is a type parameter of the function |
| `text` | 0 | a text |
| `null`, `undefined` | 1 | absence, and what the library gets for it |
| `error` | 0 | an error |
| `bytes` | 0 | a list of `uint8`, or a slice of one |
| `data` | 0 | plain data. The class is the one of the type, and its fields have rows of their own. |
| `list` | 1 | a list or a slice, and the conversion of an element |
| `task` | 1 | a promise of the library, and the conversion of its result |
| `promise` | 1 | a task for the library, and the conversion of its result |
| `function` | inputs + 1 | a function: the conversions of its inputs, then the one of its result |
| `rest` | inputs + 1 | the same, and the last input is a list with all inputs that are left |
| `union` | any | one of several. The type of the program says which part belongs to which of its types, so two parts of one kind are only possible if they are `same`. |

A conversion is followed by its parts, so a list of rows is enough and no row refers to another one. `selection/library` follows the rows once for each link that is used. The conversions of a field are followed when it is added, and a wrong number of them is an error of the caller, because no place of the program belongs to it. What they do in the output is in [part 6](06-libraries.md#7-links-and-calls).

The first function in the order of use that fails is reported at that use.

| Message of JS_PROVIDER | Case |
| --- | --- |
| N has no link | none with its id |
| N has two links | more than one |
| N has a link that does not fit its inputs | another number of conversions, or a loan for change in a form other than `native` |
| N gets a task that it does not own | an input of a native file that lends a task |
| N holds a value with a release, … and N cannot be Copyable, … | a class of the category `owner` ([part 6](06-libraries.md#8-native-files)). The place is the class. |

A module that uses such a function imports it itself. The module that declares it is not involved.

**For `emit`.** `project/emission` calls `emitModule` of `emit/module` for each output module. It returns the tree of the module or a diagnostic, and adds the runtime files that the module uses to `RuntimeFiles`.

| Query of `Links` | Answer |
| --- | --- |
| `modules.at(file)` | `OutputModule { module, path, functions, constants }`: what to define, in the order of the program |
| `instance(from, id)`, `constant(from, id)` | `ImportLink { specifier, name }`, or null if it is in the module `from` |
| `functions.at(id)` | the `FunctionLink` of a function without a body |
| `exports(file)` | rows `ExportLink { target, name }`. A target in the module becomes an `Export`. A function of another module becomes a `Reexport` of its `ImportLink`. |

## 9. Files of a build

| File | Owns | Excludes |
| --- | --- | --- |
| runtime/files.ts | `RuntimeFiles`: the runtime files that the output uses and everything those need | copying them |
| project/files.ts | `JavaScriptFile`: the path and the text of a generated file, and its source with the mappings | the text of a map: `command/maps` |
| project/start.ts | the text of `start.mjs`. It begins with `#!/usr/bin/env node`, so a package can name it as its command: npm makes the file of `bin` executable, and the first line says what runs it. It switches the source maps on, loads the module with `main` and calls it ([part 9](09-source-maps.md#4-who-switches-them-on)). If the signature of `main` says `Task<void>`, the module waits for `promiseOf(main, null)`, so its end and its error are those of the program. If nothing can end the wait, Node ends the program with code 13. | |
| project/manifest.ts | the data of `manifest.json` | writing it |
| project/emission.ts | the order of the steps, and the result: a project or one diagnostic | bodies, which `emit` translates |
| emit/link | the binding for an instance, a constant, a runtime function, an external function or a helper in the current module, with the imports this needs, and which helpers still have to be added, which bindings are never assigned again, and the first limit that is exceeded | names, which the printer chooses; how a helper is written |
| emit/helper | functions for one type: copy and release. It also writes everything that `link` was asked for: these functions, those of `memory` and `library`, tables and shared constants. | |
| emit/module | the tree of one output module: its functions, constants and exports, and the runtime files that it uses | file names and link names |

    options -> exports -> reach -> layout -> library links -> owners -> modules -> links -> entries -> emit, printer -> files, manifest

Every step before `emit` is finished for the whole program first. If one of them finds an error, nothing is emitted.

**Result.** `JavaScriptEmission { project, diagnostic, internal }`, where the project or the diagnostic is null. `internal { diagnostic, cause }` is there for a mistake in this repository. The caller adds the text of `cause`, because Tsonic 0.2.0 cannot read it. The caller is JavaScript and cannot test the class of a value, so this is not a union. `JavaScriptProject { files, runtime, profile, launcher, exports, bindings }` contains texts, numbers and lists only. `Refusal { code, message, site }` of the shared compiler has as its `site` the package, the name of the module and the offset there, or null if the options are the cause.

The manifest is `{ profile, launcher, entries, bindings }` with `entries` from `exports`. The rows of both lists have the fields of the file in its order. An export has `module`, `name`, `parameters` and `result`. A parameter or result is `Location` if it is a loan with an address, otherwise `Direct`. What a caller passes for each is in [part 3](03-loans-and-releases.md#a-caller-outside-of-the-program). A row of `bindings` is `{ id, name, specifier }`: a function without a body that the output uses, the name of its declaration, and the module that the output loads for it. They are in the order of their first use. A member that is reached by its object, and what the output makes itself, load nothing and have no row.

**One output module**

A module of the program becomes one output module if it exports a selected function or contains an instance or a constant that is used. `emit/link` returns a binding for whatever a body refers to. If it is in another module, it adds an import once. The name under which it is exported comes from `selection/links`. A function of a native file is imported from there. For a function of a library the binding is the function that `emit/library` writes ([part 6](06-libraries.md#7-links-and-calls)). A `Link` is made for one file of `Links`: `new Link(program, links, file)`. Everything that it gives a binding is never assigned again, so a reference to it needs no other name. The frames of a function and of the closures inside it share this knowledge, because a closure uses the bindings of the function.

For each type function, table and shared constant it returns a binding at the first request and remembers that it has to be written. `emit/helper` writes them after the bodies, until nothing is left.

`emitModule` in `emit/module` writes one output module. `project/emission` calls it for each file, and tests call it directly.

1. The depth of each function is checked ([high-level design, section 5](../HLD.md#5-limits-and-refusals)).
2. The functions in the order of the program, then the constants.
3. The exports in the order of `Links`. A function of another module is exported again without an import.
4. What `link` was asked for.
5. The runtime files that the module imports are added to `RuntimeFiles`.

The type functions of `emit/helper` are not exported. Each module has its own, only for the types it needs.

### The interface of the package

`src/index.ts` exports functions only. They take and return numbers, texts, truth values, and objects that an earlier function returned. The caller is JavaScript and knows nothing about ids or classes. A position that is not an unsigned number of 32 bits is a `RangeError` in the call that gets it, and nothing after `src/index.ts` checks that again. A position without a row gives a diagnostic. A text that is none of those listed here is an error of the caller and throws.

| Function | Does |
| --- | --- |
| `createOptions(worker)` | `JavaScriptOptions` without a choice |
| `selectName(options, root, name)` | adds the function that this root exports under the name. `root` is the position of the module in the program. |
| `selectEntry(options, entry)` | adds an entry of the program by its position |
| `externals(program)` | the functions without a body that the program can reach: `ExternalSite { id, instance, source, start, name, method, locations, arity }`. `instance` and `source` are the package and the name of the module, `start` is the offset of the declaration there. `method` says that the first input is the object of the function. `locations` says that the function gets a base and a key for some input or result. `arity` is the number of arguments that it gets then: one for each input, one more for each loan for change that is a place, and one more if the result is one. |
| `linkFunction(options, id, form, specifier, access, name)` | adds a link |
| `linkStatic(options, name)` | the function of the last link is a static one with this name, and the link names its class |
| `linkValue(options, kind, parts)` | adds the next conversion of the last link or of the last field |
| `linkObject(options, id)` | adds a class of plain data, by the id of its type |
| `linkField(options, name, optional)` | adds a field to the last class. Its conversion follows. An optional one is passed only if it is not `null`. |
| `linkText`, `linkNumber`, `linkTruth` `(options, name, value)`, `linkNothing(options, name)` | adds a field that the program does not see and that always has this value, or `null` |
| `emitJavaScript(program, options)` | `JavaScriptEmission` |

Options are used for one program. A result contains only texts, numbers, truth values, null, and lists of them, so a caller can write it as JSON without a function for each field. `compiler/target.d.ts` declares all of it for TypeScript, and a test compares its functions with those of `src/index.ts`.

The compiler itself as a project is in [part 7](07-command.md#6-how-the-command-is-built).

## 10. Tests

The tests of the output keep the observations that require JavaScript here. [Part 8](08-tests.md#3-shared-cases) defines how the same emitter, files and task receiver serve the cases, generated sets and applications of the shared compiler. A library call selects its entries in the root of the checked program. Runtime files come from the build of this target. A fixture that needs a pending task has its own link. No test changes the runtime to influence scheduling.

1. **Printer, by structure.** Printed text is parsed by an independent parser and compared with the tree. The trees are generated, with every expression in every operand position.
2. **Printer, by value.** Generated arithmetic is evaluated by Node and by the test.
3. **Names.** Reserved words, invalid identifiers, roots of intrinsics, two blocks in a row, nested blocks, wanted names that look like generated ones or temporaries, an arrow that refers to a later binding of an enclosing block.
   **Shared statements.** Blocks at several depths that end with random `Tail` rows, compared with the same blocks with copies of the statements.
4. **Runtime.** Each file directly in Node, including two threads for `mutex` and `shared-worker`.
5. **Catalog.** Equal to the exports of the files. The texts and names of the failures are equal to those of the frontend.
6. **Project.** Programs built by hand, each with only what the rule is about: every message of [section 8](#8-selection), what is reached and what is not, link names that collide, exports of another module, and the manifest. The files are loaded in Node.
7. **Modules.** `test/module.test.mjs`: exports, imports between modules, runtime files, and each limit with the largest depth that works and one more.
