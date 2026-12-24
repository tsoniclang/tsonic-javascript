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
        letters.mjs
        library.mjs
        map.mjs
        pattern-text.mjs
        pattern.mjs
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
        fixed.ts              types whose objects never change
        key.ts                what is known about the key of an address
        layout.ts             the answers of all files
        loan-edges.ts         which edges between loans count here, and their keys
        loan-forms.ts         which loans need an address, and which key reaches them
        loan-place.ts         what a slot of a loan stands for
        loan.ts               the answers about loans
        memory.ts             the size of a type in shared memory
        place.ts              steps and types of a place
        release.ts            types that have something to release
        shape.ts              the form of each closed type
        thread.ts             how the owners of a `Shared` are counted
        union.ts              the tag of each arm
        view.ts               the names in an interface value
      selection/              what is emitted, into which file, under which name
        diagnostic.ts         why a program cannot be emitted
        entries.ts            whether code outside can call them
        exports.ts            the functions that the caller can use
        conversion.ts         what happens to a value between the program and a library
        library.ts            how the output reaches functions without a body, and plain data
        links.ts              names between modules
        locks.ts              whether the output can use a `Mutex`
        modules.ts            which module becomes which file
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
        memory.ts             load and store in shared memory
        module.ts             one output module
        number.ts             arithmetic, comparison, conversion
        part.ts               a complete block with the values that it ends with
        place.ts              places and addresses
        plan.ts               what is known about a body before it is written
        regions.ts            which operations of a scope a `try` contains
        releases.ts           the lists of releases of a body, without the releases that do nothing
        exits.ts              the exits of each operation, and which releases can fail
        cases.ts              the different lists of a region, and their numbers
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
        union.ts              which arm is active, and a value in a wider union
        unknown.ts            the operations of an `Unknown`
        variable.ts           the declarations before an operation or a `try`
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

`Program` stands for the folders `program` and `core`, and for what their rows refer to: `types`, `names/standard`, `source/project`, `source/external`, `source/facts` and `syntax/operators`. `base` and `platform` come with it. `index.ts` is after all folders. `test/structure.test.mjs` checks the order, the circles, the length and the inputs of functions, and that nothing is declared without a use. It gets the rules from the frontend, so another backend uses the same ones. No file has more than 600 lines, also none of the tests; 500 are preferred. A file is split where it has two subjects.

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
| strength.ts | where parentheses are needed |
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
| fault.mjs | `divisor`, `overflow`, `shift`, `conversion`, `bounds`, `foreign`, `order`, `separator`, `missing`, `group`, `reentry` `(operation, site, start, end)`, and `uncopied()` for a mistake in the output: the failures of the language. Each throws and never returns. The message is the text of the language, and `category` the name of the failure. | |
| round.mjs | `round32(value)`: exact `bigint` to `float32` | |
| array.mjs | `change(array, positions, values)`: puts the values into the array and returns it, for a constant array that is mostly zero. `cutList(list, count, release)`: releases the elements from `count` on, the last one first, also after an error. `resizeList(list, count, value, copy, release)`. `gaps(list, positions)`: a new array with the elements at these positions, as far as the list has them. `leaveOut(list, positions)`: closes the gaps of these elements in the list itself, in one pass, and returns it. | |
| task.mjs | `startTask(frame, release)`: a task with `take(consumer)` and `close()` | |
| atomic.mjs | `createAtomic(Kind, value)` | |
| mutex.mjs | `createMutex(size, store, value)`, `lock(mutex, load, operation, site, start, end)`, `unlock(guard, store)` | fault |
| shared.mjs | `share(value)`, `retain(handle)`, `upgrade(handle)`, `leave(handle)`: owners on one thread, counted by a number | |
| shared-worker.mjs | `shareAcross`, `retainAcross`, `upgradeAcross`, `leaveAcross`: owners in several threads, counted by a `bigint` in shared memory. `keepLocal(handle)` marks a handle that cannot be posted. | |
| worker.mjs | `launch()`: starts `worker.mjs` in a worker | |
| bytes.mjs | a list of `uint8` as `{ data, count }`: `makeBytes(data)`, `addByte`, `popByte`, `removeByte`, `clearBytes`, `dropBytes(list, count)` for the first bytes, `reserveBytes`, `resizeBytes`, and for a library `copyPart(data, start, end)` and `bytesFrom(data)`, and `copyNumbers(data, start, end)` and `bytesOfNumbers(list)` where it has a list of a type parameter | |
| slice.mjs | `checkPart(count, from, to, …)`, `exchange(data, start, count, first, second, …)`: two elements of a part change places, `joinPart(part, separator)` | fault |
| map.mjs | `entry(map, key, …)`, `get(map, key)`, `put(map, key, value, release)`, `replace(map, key, value)`, `take(map, key)`, `include(set, key)`, `clearMap(map, release)`, and for a loop `first(map)`, `following(cursor)` | fault |
| pattern.mjs | `test(pattern, text)`, `search(pattern, text, from)`, `matches(pattern, text)`, `swap`, `swapAll`, `rewrite`, `rewriteAll` `(text, pattern, by)`, `divide(text, pattern)`, `matchStart(match)`, `matchEnd(match)`, `groupText`, `groupStart`, `groupEnd` `(match, number, …)`, `namedText`, `namedStart`, `namedEnd` `(match, name, …)` | position |
| pattern-text.mjs | `createPattern(text, flags)` | reader |
| reader.mjs | `readPattern(text)`, `readMistake(flags)`: the reader of the frontend. Each gives a mistake or null. It is made when this repository is built ([values.md](values.md), section 10). | |
| text.mjs | `compareText`, `countCharacters`, `countBytes`, `trimText`, `splitText`, `encodeText`, `decodeText`, `textOfCode`, `showDouble`, `showSingle`, `readInteger`, `readWide`, `readDouble`, `readSingle` | fault |
| letters.mjs | `upperText`, `lowerText` | |
| position.mjs | `startOf`, `endOf`, `placeIn`, `placeAt`, `findText`, `findLast`, `afterText`, `codeAt`, `nextPlace`, `previousPlace`, `sliceText` | fault |
| library.mjs | `textFrom(value)`, `errorFrom(value)`; for an `Unknown`: `foundUnknown(value, tag)`, `readText`, `readTruth`, `readWhole`, `readWideWhole`, `readFloat` | |
| promise.mjs | `awaitPromise(promise, receive)`, `promiseOf(task, give)` | library |
| sequence.mjs | `startSequence(frame, release)`, `Item` | |

`…` stands for `operation, site, start, end`, as in `fault.mjs`. `emit/unknown` uses the readers for an `Unknown` ([values.md](values.md), section 8).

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
| selection/options.ts | what the caller selects, one choice after the other: exports, links, main thread or worker | whether the selection is valid |
| selection/diagnostic.ts | `JavaScriptDiagnostic`, the codes, the place in the source | |
| selection/exports.ts | the functions that the caller can use and their exported names; codes JS_ROOT and JS_NAME | names between modules |
| selection/entries.ts | whether the types of an exported function can be used from outside; code JS_ENTRY | which functions are exported |
| selection/conversion.ts | the conversions, and where each one ends | what they do in the output |
| selection/library.ts | a function without a body and the export that implements it, with the form of the call; the fields of plain data; code JS_PROVIDER | loading or running it, and which state the library has |
| selection/modules.ts | which source module becomes which output file, and what is defined in it | |
| selection/locks.ts | for each `Mutex` that is used whether the thread and the value allow it; codes JS_PROVIDER and JS_LIMIT | the layout in memory, which is in `layout/memory` |
| selection/links.ts | the names under which modules export to each other and to the caller | names inside a module, which the printer chooses |
| runtime/files.ts | `RuntimeFiles`: the runtime files that the output uses and everything those need | copying them |
| project/files.ts | `JavaScriptFile`: the path and the text of a generated file | |
| project/launcher.ts | `start.mjs` and, for workers, `worker.mjs`, as trees. `start.mjs` begins with `#!/usr/bin/env node`, so a package can name it as its command: npm makes the file of `bin` executable, and the first line says what runs it. If the signature of `main` says `Task<void>`, the program is started with `await promiseOf(run(), null);`, so its end and its error are those of the module. The main thread ends with the code of the worker. `start.mjs` waits for `launch()`: if it is loaded in a worker, an error of the program is the error of its import. | |
| project/manifest.ts | the data of `manifest.json` | writing it |
| project/emission.ts | the order of the steps, and the result: a project or one diagnostic | bodies, which `emit` translates |

    options -> exports -> reach -> library, modules -> links -> layout -> locks -> emit, printer -> files, manifest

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
| `native` | a function of a native file, `f(a, b)`. A loan for change is a base and a key. | none: the function takes the values of the program as they are |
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

| Conversion | Parts | Meaning ([libraries.md](libraries.md), section 8) |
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

A conversion is followed by its parts, so a list of rows is enough and no row refers to another one. `selection/library` follows the rows once for each link that is used. The conversions of a field are followed when it is added, and a wrong number of them is an error of the caller, because no place of the program belongs to it. What the conversions do in the output is in section 7 of [values.md](values.md).

The first function in the order of use that fails is reported at that use.

| Message of JS_PROVIDER | Case |
| --- | --- |
| N has no link | none with its id |
| N has two links | more than one |
| N has a link that does not fit its inputs | another number of conversions, or a loan for change in a form other than `native` |

A module that uses such a function imports it itself. The module that declares it is not involved.

**Locks.** `Reach` collects the first operation that creates or locks each type of `Mutex`. The operation is the place of the message.

| Code | Message | Case |
| --- | --- | --- |
| JS_PROVIDER | Synchronous mutex operations require the Node worker profile | output for the main thread |
| JS_PROVIDER | Worker mutex needs finite inline storage | a class that contains itself, or more than 128 types inside each other |
| JS_PROVIDER | Worker mutex cannot transfer a loan or an unresolved field | a field holds a loan |
| JS_PROVIDER | Worker mutex has no transferable layout for K | a text, a position, a list, a function, an interface or a resource |
| JS_LIMIT | Worker mutex payload exceeds the supported buffer size | more than 2^32 - 8 bytes |

**Output modules.** A module becomes a file if a selected export belongs to it or if it defines a function or a module constant that is needed. The files are `module0.mjs`, `module1.mjs` and so on in the order of the program.

**Link names.** The name that a module exports is data of the tree (`Export { binding, name }`), and importers use the same text. The name inside the module can differ. So modules can be printed in any order.

The names for the caller come first and are never changed. A linked function that its own module exports to the caller is imported under the first of these names. Any other linked function or constant is exported under its declared name. If the module exports something else under it, or if it is `then`, a number is added: `size_1`. Functions come before constants, both in the order of the program.

**For `emit`.** `project/emission` calls `emitModule` of `emit/module` for each output module. It returns the tree of the module or a diagnostic, and adds the runtime files that the module uses to `RuntimeFiles`.

| Query of `Links` | Answer |
| --- | --- |
| `modules.at(file)` | `OutputModule { module, path, functions, constants }`: what to define, in the order of the program |
| `instance(from, id)`, `constant(from, id)` | `ImportLink { specifier, name }`, or null if it is in the module `from` |
| `functions.at(id)` | the `FunctionLink` of a function without a body |
| `exports(file)` | rows `ExportLink { target, name }`. A target in the module becomes an `Export`. A function of another module becomes a `Reexport` of its `ImportLink`. |

**Result.** `JavaScriptEmission { project, diagnostic, internal }`, where the project or the diagnostic is null. `internal { diagnostic, cause }` is there for a mistake in this repository. The caller adds the text of `cause`, because Tsonic 0.2.0 cannot read it. The caller is JavaScript and cannot test the class of a value, so this is not a union. `JavaScriptProject { files, runtime, profile, launcher, exports, bindings }` contains texts, numbers and lists only. `JavaScriptDiagnostic { code, message, site }` has as its `site` the package, the name of the module and the offset there, or null if the options are the cause.

The manifest is `{ profile, launcher, entries, bindings }` with `entries` from `exports`. The rows of both lists have the fields of the file in its order. An export has `module`, `name`, `parameters` and `result`. A parameter or result is `Location` if it is a loan with an address, otherwise `Direct`. `Cell` no longer exists. What a caller passes for each is in [values.md](values.md), section 11. A row of `bindings` is `{ id, name, specifier }`: a function without a body that the output uses, the name of its declaration, and the module that the output loads for it. They are in the order of their first use. A member that is reached by its object, and what the output makes itself, load nothing and have no row.

**The caller copies the runtime.** `JavaScriptProject.runtime` lists the file names. The command copies them from `dist/runtime` into `runtime/` of the output. A caller of the API does the same.

### The interface of the package

`src/index.ts` exports functions only. They take and return numbers, texts, truth values, and objects that an earlier function returned. The caller is JavaScript and knows nothing about ids or classes. A position that is not an unsigned number of 32 bits is a `RangeError` in the call that gets it, and nothing after `src/index.ts` checks that again. A position without a row gives a diagnostic. A text that is none of those listed here is an error of the caller and throws.

| Function | Does |
| --- | --- |
| `createOptions(worker)` | `JavaScriptOptions` without a choice |
| `selectName(options, root, name)` | adds the function that this root exports under the name. `root` is the position of the module in the program. |
| `selectEntry(options, entry)` | adds an entry of the program by its position |
| `externals(program)` | the functions without a body that the program can reach: `ExternalSite { id, instance, source, start, name, method, locations, arity }`. `instance` and `source` are the package and the name of the module, `start` is the offset of the declaration there. `method` says that the first input is the object of the function. `locations` says that the function gets a base and a key for some input or result. `arity` is the number of arguments that it gets then: one for each input, one more for each loan for change, and one more if the result is one. |
| `linkFunction(options, id, form, specifier, access, name)` | adds a link |
| `linkStatic(options, name)` | the function of the last link is a static one with this name, and the link names its class |
| `linkValue(options, kind, parts)` | adds the next conversion of the last link or of the last field |
| `linkObject(options, id)` | adds a class of plain data, by the id of its type |
| `linkField(options, name, optional)` | adds a field to the last class. Its conversion follows. An optional one is passed only if it is not `null`. |
| `linkText`, `linkNumber`, `linkTruth` `(options, name, value)`, `linkNothing(options, name)` | adds a field that the program does not see and that always has this value, or `null` |
| `emitJavaScript(program, options)` | `JavaScriptEmission` |

Options are used for one program. A result contains only texts, numbers, truth values, null, and lists of them, so a caller can write it as JSON without a function for each field. `compiler/target.d.ts` declares all of it for TypeScript, and a test compares its functions with those of `src/index.ts`.

The files of the package that are not compiled:

| File | Owns |
| --- | --- |
| command | the command `tsonic-js` ([command.md](command.md)) |
| libraries | the reader for npm ([libraries.md](libraries.md)) |
| runtime/node.json | the platform files that are approved for the compiler itself |
| scripts/build.mjs, target.mjs | building the package with the released compiler: `dist` has the compiled files, the runtime files in `dist/runtime`, and the command in `dist/command`. Only `target.mjs` has the form in which that compiler takes the functions on text. |
| scripts/command-package.mjs, first-command.mjs | the sources of the command, and its first build ([command.md](command.md), section 8) |
| scripts/project.mjs | a project of files that a script knows, its check, and writing an output |
| scripts/target-sources.mjs | the files of this repository as input of a compiler: every `.ts` file in `src` in the order of its path, the external functions on text with their rules, and the files of the frontend that they import as `@folder/name` |
| scripts/compiler-project.mjs | the compiler as a project: the exported frontend, and this repository if it is wanted. All files are roots. |
| scripts/generate.mjs | emitting the compiler with its platform |
| scripts/build-frontend.mjs, check-frontend.mjs | the commands of [rebuild.md](../rebuild.md): the first uses the installed package, the second an emitted compiler |
| scripts/load-compiler.mjs | the functions of an emitted compiler, by its manifest |
| scripts/pattern-reader.mjs, join.mjs | `runtime/reader.mjs`: the reader of patterns of the frontend, compiled by the compiler that was just built, and several modules joined into one file ([values.md](values.md), section 10) |
| scripts/platform-files.mjs, verify-platform.mjs | comparing the platform files with `runtime/node.json`, and showing that loading them does nothing |
| scripts/release.mjs | the archives of a release and their check ([release.md](../release.md)) |
| scripts/inputs.mjs | the files that the build reads, also those of the frontend and of `node-js` |
| scripts/check-dist.mjs | that `dist` was built from these files, before packing |

The compiler as a project selects the functions of `index.ts` of the frontend and of `src/index.ts`. Its functions without a body are linked in the form `native` to `./platform.mjs`. The exported frontend, `project.json`, names them and says how they behave, in the form of a file with rules ([command.md](command.md), section 7). The name and `arity` of each one are compared with the function that the platform has, and the text with the rules is compared with a digest in `runtime/node.json`.

## 6. Rules covered

JS_ROOT and JS_NAME in `exports` (R458, R459), JS_PROVIDER for links in `library` (R460, R461), JS_PROVIDER and JS_LIMIT for a `Mutex` in `locks`, JS_LIMIT for nested blocks, types and constants in `emit`. JS_OPERATION (R465) has no successor. `emit` handles every operation, and the compiler checks that no case is missing. Every `Call` in a program has a closed target. A call through an interface that no class has gets the name `member_N` in the table, and it never runs because no value of the interface can exist.

## 7. Tests

1. **Printer, by structure.** Printed text is parsed by an independent parser and compared with the tree. The trees are generated, with every expression in every operand position.
2. **Printer, by value.** Generated arithmetic is evaluated by Node and by the test.
3. **Names.** Reserved words, invalid identifiers, roots of intrinsics, two blocks in a row, nested blocks, wanted names that look like generated ones or temporaries, an arrow that refers to a later binding of an enclosing block.
   **Shared statements.** Blocks at several depths that end with random `Tail` rows, compared with the same blocks with copies of the statements.
4. **Runtime.** Each file directly in Node, including two threads for `mutex` and `shared-worker`.
5. **Catalog.** Equal to the exports of the files. The texts and names of the failures are equal to those of the frontend.
6. **Project.** Programs built by hand, each with only what the rule is about: every message of section 5, what is reached and what is not, link names that collide, exports of another module, and the manifest. The files are loaded in Node.
7. **Whole programs.** The other tests in `test/*.test.mjs` use the command and run its output.
8. **Cases of the language.** `test/cases.test.mjs` runs the cases with calls of `test/cases` in the frontend ([design](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/12-cases.md)). It reads the files beside the installed `@tsonic/host`. Another test runs the calls once more [with a text of `code` added](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/12-cases.md#a-case-with-a-text-added) to each project: every ninth case, and all with `STEP=1`. A third test exports every function of the accepted cases, also of those without calls, emits what the frontend still accepts and parses the result. The only diagnostics it allows are those of the exports and of a `Mutex` outside of a worker.

   `test/written.test.mjs` runs each generic function of the cases with chosen types, and the same function with these types written into its body. Both have to give the same result or the same error. The types are `int32`, the numeric types of a bound that has some, the shapes that the body asks about, a union with each of them, and a type whose release throws, which the template cannot know: `Task<void>`, or a `Shared` of a class with such a field if the bound asks for `Copyable`. `test/support/written.mjs` makes the two programs and the inputs. For a bound with fields it takes records with these fields, also with one more and with one whose release throws, for `Indexed` a list, and for an interface each class of the source that names it. A function is left out if its bound depends on another type parameter or names an interface that no class of the source has, or if no simple value exists for an input, and a choice if the frontend refuses the written body, for example because the answer of a test is known there.

   `test/nested-releases.test.mjs` runs random programs with fixed seeds: values up to three levels inside of others, some of which fail when they are released, in a function that clears, removes, replaces or drops them. `test/support/releases.mjs` also gives the expected order of the releases and the errors that arrive. If several releases fail, the last error arrives, and all values are released once.

   `test/generic-forms.test.mjs` runs random functions with loops, errors, tasks, sequences and closures, also with fixed seeds. Each program has four forms: generic, and written out for each of its types, both with and without a test in each function that could throw. All four give the same result, and all values are released once. `programs.mjs` in `test/support/forms` makes the forms, `bodies.mjs` the bodies, and `values.mjs` has the classes and the types. `test/support/run-text.mjs` compiles and runs such a text.
9. **Waiting.** `test/waiting.test.mjs` runs programs with tasks and sequences and closes them at each point where they wait. `test/async.test.mjs` does it for async sequences, and `test/start.test.mjs` for the program itself.
10. **Comparison with 0.2.0.** The same programs with the released compiler, recorded once. [comparison.md](comparison.md) describes the corpus, the tool and the rule behind each older test.
11. **Size and speed.** `test/cost.test.mjs` runs the loops of [test/cost](../../test/cost/README.md) and compares their results with handwritten functions. The README there has the measured times, also of the compiler on its own source.

### Files

Every file is named here or in the design of [the command](command.md), [the reader](libraries.md) or [the comparison](comparison.md). `test/structure.test.mjs` compares the names with the disk.

| File in `test` | Subject |
| --- | --- |
| structure.test.mjs | folders, imports, sizes, and the files of the designs |
| output.test.mjs, with `output/` | the printer: generated trees, names, parentheses, numbers, texts |
| runtime.test.mjs, with `runtime/thread.mjs` | each file of the runtime, the catalog, and the texts of the failures against the frontend, which `support/failure-texts.mjs` reads |
| project.test.mjs, with `project/` | selection, links, manifest and messages, for programs built by hand |
| body.test.mjs, number.test.mjs, layout.test.mjs, callee.test.mjs, with `program/` | bodies built by hand: statements, numbers, places of loans, calls |
| scope.test.mjs, release.test.mjs, order.test.mjs | random bodies: what each way out releases, and in which order |
| update.test.mjs, keys.test.mjs, copies.test.mjs, constants.test.mjs, objects.test.mjs | assignment in place, keys of addresses, copies, constants, literals of objects |
| programs.test.mjs, numeric.test.mjs, faults.test.mjs, places.test.mjs, replace.test.mjs, borrows.test.mjs, sharing.test.mjs, with `programs/` | whole programs: expressions, numbers, failures, places, `exchange` and `replace`, loans |
| cleanup.test.mjs, closure.test.mjs, closure-release.test.mjs, loans.test.mjs | releases on every way out, closures and what they own, random functions on loans |
| views.test.mjs, selection.test.mjs, unions.test.mjs, parts.test.mjs, records.test.mjs, records-in-programs.test.mjs | tests and tags of unions, fields that several members have, records |
| elements.test.mjs, values.test.mjs, slices.test.mjs, letters.test.mjs | arrays, lists, maps, texts, slices, upper and lower case |
| dispatch.test.mjs, interfaces.test.mjs, specialization.test.mjs | interface values, one body for each closed type |
| suspension.test.mjs, waiting.test.mjs, async.test.mjs, start.test.mjs | tasks and sequences, and the start of a program |
| shared.test.mjs, thread.test.mjs, worker-locks.test.mjs | `Shared`, threads, `Mutex` |
| module.test.mjs, exports.test.mjs, loading.test.mjs | the modules of the output, what they export, loading them |
| cases.test.mjs, written.test.mjs, evaluate.test.mjs, with `evaluate/` | the cases of the frontend, generic functions against written types, the interpreter against the output |
| pairs.test.mjs | programs of the frontend in which a failed release, or the error of a type parameter, leads to a handler or a finalizer, and bodies with several results that nobody gets: each gives what the model of the language in the frontend gives, and the same as its twin |
| given-away.test.mjs | programs of the frontend in which a value is given away and its place filled again: each object is released exactly once |
| bodies.test.mjs | random bodies of the frontend with values that have to be finished: each one that is accepted gives what the judge of the frontend says, for every input. COUNT and SEED choose others |
| conditions.test.mjs | programs of the frontend that rely on a condition with several parts: with each member of the union, everything that is made ends once. STEP=1 takes all conditions with up to three tests. The same for a write behind a condition, with a change in between |
| known-arms.test.mjs | programs of the frontend with a union that has an arm that has to be finished: each object ends exactly once, for every answer of the conditions |
| number-bounds.test.mjs | functions with a bound such as `int32 \| float64`: every operation with every pair of numeric types, and generated bodies, against the same body with the type written into it. EVERY=1 takes all pairs, COUNT and FROM choose the generated bodies |
| examples.test.mjs, f03.test.mjs, with `f03/` | the programs of `examples`, and one larger program |
| cost.test.mjs, with `cost/` | size and speed |
| declarations.test.mjs, dist.test.mjs | `compiler/target.d.ts`, and whether `dist` belongs to the sources |
| command.test.mjs, command-js.test.mjs, with `command/` | [the command](command.md) |
| replay.test.mjs, with `replay/` | [the comparison](comparison.md) |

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
5. 0.2.0 took contracts by the offset of a declaration, with a revision, and providers with evidence that loading them does nothing. Now a function without a body has an id. Its rules are in a file beside the declaration and its code in a native file beside both ([command.md](command.md), section 7), or it belongs to a library. There is no revision, no evidence, no profile of a provider and no choice of a convention, so no program is refused because of them, and a row of `bindings` in the manifest has other fields.
6. An array of numbers is an ordinary array for a native file and for a caller, and no longer an `Int32Array` or another typed array. Only an array of `uint8` is a `Uint8Array`. The reasons are in [values.md](values.md), section 1.
7. The message of a failure of the language is a text, such as `Division by zero`. 0.2.0 had the name of the failure there. The name is still in `category`.
8. An array whose elements are released is empty afterwards. In 0.2.0 it kept the released elements.
