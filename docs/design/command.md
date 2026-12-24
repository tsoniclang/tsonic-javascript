# The target `js` of the command

The command line is written in Tsonic in the folder `command` of the repository `tsonic`. [Part 21](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/21-command.md) of its design has the commands, the settings, the rounds in which sources are found, and the interface `Target`. The rules for packages, files and names are in [part 13](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/13-modules.md). This file says what this repository adds.

## 1. Files

    command/
        main.ts             main: makes the target, runs the command, ends with its code
        target.ts           the class JavaScript, which implements Target
        settings.ts         the fields of `js` in tsonic.json
        describe.ts         the steps of the reader as calls of `Answer`
        links.ts            the steps of the reader as calls of the backend, and the links of native files
        manifest.ts         the text of manifest.json
        create.ts           the files of `new`
        reader.ts           the functions of reader.mjs
        reader.mjs          npm and Node: packages, the reader, native files
        reader.rules.json
        steps.mjs           an answer of the reader and its links as steps
        support.mjs         the limits of the reader
    scripts/
        command-package.mjs the sources of the command: as a list, and as one package
        first-command.mjs   the first build
        project.mjs         a project of the frontend for the scripts

| File | Owns | Excludes |
| --- | --- | --- |
| `main` | the start | everything else |
| `target` | which file answers which question of the command | the answers |
| `settings` | `worker`, `exports` | `output`, which every target has |
| `describe`, `links` | one call for each word of a step | the form of the answer in JavaScript |
| `manifest` | the fields of `manifest.json` and texts in it | what is exported |
| `reader.mjs` | what only Node can do: `package.json`, the compiler of TypeScript, how the output imports a native file | the calls of the frontend and the backend |
| `steps.mjs` | the order of the steps, and the comparison of a library with the one that was described | reading types |
| `support.mjs` | what is left out with the reason `not supported yet` | the steps |

## 2. The settings of `js`

| Field | Default | Meaning |
| --- | --- | --- |
| `worker` | `false` | the output can start threads |
| `exports` | none | functions that JavaScript calls: for each file a list of names. The path is that of the module, so it is `src/greet.ts` also if `src/greet.js.ts` is in force. Only a package without `main` can have it. |
| `output` | see part 13 | |

    { "targets": { "js": { "exports": { "src/greet.ts": ["greet", "leave"] } } } }

## 3. The libraries of a package

- The `dependencies`, `optionalDependencies` and `peerDependencies` in the `package.json` of the package that asks are looked up in the folders `node_modules` from the package upwards, as Node does it. For the package of the command, `devDependencies` count too. No folder is searched.
- The instance of a package is its name in npm, its version and its place from the folder of the command. So two copies are two instances. The reader for npm makes the same text for its packages.

## 4. The reader

The reader for npm needs the compiler of TypeScript, so it is a native file. Its answer has many small rows of different forms, and a description of such objects is not possible yet. So it gives them one after the other: `next()` goes to the next step, `word()` is its name and `text(i)`, `number(i)`, `truth(i)` are its values. A step is one call of `Answer` or of the backend and has its name. `describe.ts` and `links.ts` make the call. A word that they do not know is a defect and ends the command.

| Steps for | Words |
| --- | --- |
| the description | `module`, `item`, `type`, `member`, `refer`, `pass`, `fact`, `writes`, `calls`, `requires`, `thread`, `contains`, `allow`, `omit`, then `call`, `input`, `kind`, `alternative`, `value` and `end` for an omission with inputs, and `found`, `missing` for each name |
| the links | `function`, `static`, `value`, `object`, `field`, `fixed`, and `refuse` |

TypeScript is loaded at the first question and not at the start. A program without a library of npm and without native files does not pay for it.

An export that the library does not have is not an omission. Neither declared nor omitted, it is LINK03 at its import.

## 5. The limits of the reader

The declarations of a library can need more than the frontend takes. What it takes is in one place, `support.mjs`:

| Field | Value | Meaning |
| --- | --- | --- |
| `data` | no | plain data with parts that are not copied or that can be of any type (`Unknown`), and a list of values for a field. The frontend copies a value of a library field by field, so it takes only fields that it can copy, and no statement about a field ([part 14](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/14-descriptions.md), section 5). |
| `names` | `string`, `float64`, `boolean`, `void`, `never`, `null`, `owned`, `Slice`, `uint8`, `[]`, `Error`, `Task`, `Unknown` | the names that the text of a declaration can use, besides the types that the answer declares |

A declaration that needs more is left out with the reason `not supported yet` and what is missing, for example `not supported yet: plain data that is not copied`. Its inputs are known, so it rules calls out like any other omission. An input whose type cannot be written is given by its kinds. An omission with an input that no value of Tsonic can be, such as a `symbol`, rules nothing out, so it is dropped if something with its name is declared, and else stated without its inputs. The frontend takes an input without kinds for one of which nothing is known. A class that is left out covers its members. Another name for it is left out as well. So everything in the answer of the reader is either passed on or omitted with a reason, and a test counts both.

**Type parameters of functions** are declared as they are. A program chooses the types, and each choice is checked like a declaration with the types written out. The frontend refuses a type with a loan or with something to release. A function as a `T` is refused too: an input with the type `T` is lent, and a library could keep the function that it gets there. An input that contains a function by its type is `owned` and says how it is called.

**Classes.** The answer has no class with type parameters ([libraries.md](libraries.md), section 4). The compiler copies plain data field by field, so each field has to be a value that it can copy. From this follows:

- An optional field that cannot be declared is left out alone, and the output never passes it.
- A required field that cannot be declared leaves the whole class out, because no object can be made without it. What uses the class is left out then too, and this is repeated until nothing changes.
- A field with a list of values has no place for the list. If it is required, it becomes `readonly`: the constructor has the list, and nothing can change the field later. If it is optional, it is left out.

`node-types.test.mjs` gives the frontend everything in Node with these limits.

## 6. Links

A link says how the output reaches a function of a library. The frontend never sees it. The reader makes one for each declaration ([libraries.md](libraries.md), section 8), with the id that the frontend got.

After the check the command asks the backend for the functions without a body that the program can reach, `externals(program)`. For each one with a link of the reader it gives the link to the backend: `linkFunction` with the import and the form of the call, then `linkValue` for each conversion ([output.md](output.md), section 5). Links that the program does not reach are not passed on. The classes of plain data are passed with `linkObject` and `linkField`, without the fields that `support.mjs` left out.

**One owner for each comparison.** Each one is made where both sides are known, before anything is written.

| Finding | When | Who |
| --- | --- | --- |
| no link, two links, a link that does not fit | the number of rows with this id is not one, or the conversions do not fit the inputs | backend |
| another state | the files of the library are not those that were described | command |
| cannot be loaded | the output is in a place from which the name of the import leads to another copy of the package | command |

For the second one the reader gives the folder of each described package and the files that it has read, and `contentOf` computes the state again when the links are made. For Node itself this is the package `@types/node`. All findings of the command are printed, and nothing is written then. The code is `JS_PROVIDER` for all of them.

## 7. Native files

For `render.ts` the native file is `render.mjs` beside it, or in the place that `native` in `tsonic.json` names. Each function has the export with its name. Overloads share one export. The rules are in `render.rules.json` ([part 14](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/14-descriptions.md), section 4).

**The exports.** For each function that the program can reach, `exported` reads the native file as text and takes the names that it exports from the parser of TypeScript. It does not run the file. If the file or the export is missing, the command ends with `JS_PROVIDER` at the declaration. A file with `export *` can have more names than its text shows, so a missing name is left to Node there.

**The import** (B9 in part 13). The output refers to the file in place. `pathTo` and `named` in `reader.mjs` make the text, and `planned` for the file of this package that its own first build has not put in its place yet:

| File | Import |
| --- | --- |
| of the package itself | the path from the folder of the output |
| of an installed library, and Node finds it by the name of the npm package and its path there from the folder of the output | this name: `@tsonic/node-js/src/process.mjs` |
| of another installed library: one inside of another library, or one whose `exports` leave the file out | the path from the folder of the output. Such an output works where it was built, and not when it is installed elsewhere. |

`named` gets the files of all libraries at once and asks Node: one new process in the folder of the output, or in the first folder above it that is there, calls `import.meta.resolve` with each name. This function asks from its own module, and a text that Node evaluates is a module of the current folder. The process starts without `NODE_OPTIONS` and without the options of the one that builds, so only the default conditions count. The real path of what it finds has to be the file. `require.resolve` has other conditions, and the lookup of TypeScript, which the reader uses for described packages (section 6), prefers types.

A path or a name has the form of a URL. A native file is loaded when the output is loaded. It must do nothing then that can be noticed, also not through what it imports: it may prepare private data, and it may not print, open or write something, start a thread or register a function. Its author guarantees this ([boundaries](https://github.com/tsoniclang/tsonic/blob/main/spec/current/BOUNDARIES.md)); the compiler does not test it.

**Classes.** The native file exports the class with its name. `Box.constructor` is `new Box(…)`, a method is called on its object, and a static function on the class. An object of a class with the category `handle` is what the file made, and the program only passes it on. A class with the category `value` has its fields in the object. The program reads them there and copies an object with exactly these fields, so the file must not expect the prototype in a value that it gets back.

A native file gets the values of the program as they are ([embedding](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/embedding.md)), and its errors are not changed.

## 8. How it is built

The program consists of the frontend, `src`, `command` of `tsonic` and `command` of this repository. `commandSources` in `scripts/command-package.mjs` has this list. A name `@folder/name` is a path there.

| Build | By | Result |
| --- | --- | --- |
| the first, a part of `npm run build` | `scripts/first-command.mjs`, with the compiler that was just built. It knows all files, so it has no settings, no patterns and no search. | `dist/command` |
| by the command itself, a test | `node scripts/command-package.mjs FOLDER` writes the same sources as one package, and `tsonic-js build` builds it | the same bytes as the build after it |

The native files are used in place. So `dist/command` refers to `../../command/reader.mjs` and to `../compiler/platform.mjs`, and `@tsonic/node-js` is a dependency of this package.

`scripts/project.mjs` is what the scripts need to compile sources that they know: a project from files in memory, the rounds of questions, the rules of functions, and writing the output. A finding ends the script. It gets the functions of the compiler as an input, so it works with any generation of it. It imports nothing from npm, because the compiler has to be built where there are no packages ([rebuild.md](../rebuild.md)).

`bin` in `package.json` is `dist/command/start.mjs`. The archive for npm has `dist`, `libraries` and the three native files of `command`. The sources and `scripts` are not in it.

## 9. Tests

    test/
      command.test.mjs        the cases in `command/contract` of `tsonic`, failures while writing, builds at the same time, limits of settings
      command-js.test.mjs     the cases in `test/command/js`, and the command that builds itself
      install.test.mjs        packages from `npm pack`, installed without network outside of the repository, and started there
      describe.test.mjs       the steps for an answer and for the links, with a stand-in for the command
      node-types.test.mjs     the description of every export and member of Node at once, checked by the frontend
      npm.test.mjs            programs that use functions of Node and of packages, compiled and run
      shapes.test.mjs         the ways in which packages write their exports, each one called by a program
      choices.test.mjs        classes with type parameters, described for the types that a package names
      typings.test.mjs        ways to write a type that well-known packages use, each one called by a program
      callbacks.test.mjs      the same for functions that a package gets and gives
      foreign.test.mjs        native files and their rules
      support/project.mjs     a package for a test: its settings, the command, the output
      support/packages.mjs    a project with packages for these tests

Every test of a whole program starts the command of `dist`. `faults.mjs`, which makes the calls that change files fail, refuses every path outside of the temporary folder of the case.

The stand-in in `describe.test.mjs` keeps the rules of part 11 that the reader can break: an id is used once and declared before a fact names it, no kind comes twice, a member follows its class, every operation has `requires` and `thread`. It runs with these limits and with everything switched on.
