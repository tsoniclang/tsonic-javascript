# The command and the files of a project

How the command `tsonic-js` finds the sources of a program, and how the command, the scripts and the backend use the functions of the frontend for it. The rules for packages, files and names are in [part 13](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/13-modules.md) of the design of the frontend, the functions in [part 11](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/11-interface.md).

The folder `command` of the repository `tsonic` will do this for every target, written in Tsonic. The files `package`, `files`, `libraries` and `collect` below have the same tasks and names as there. They are removed when `command` exists, and so is `sources`. `npm` and `driver` stay with this target.

## 1. The command

    tsonic-js build [--worker] [--diagnostics COUNT] [--contracts FILE] [--providers FILE]
    tsonic-js       [--worker] [--diagnostics COUNT] [--contracts FILE] [--providers FILE] --out DIR
                    (--app FILE | --library FILE --export NAME ...)

The folder in which the command runs is the package.

**`build`** does what the `tsonic.json` in this folder says, for the target `js`:

| Package | Roots | Result |
| --- | --- | --- |
| with `main` | the module `main` | modules in the folder `output`, by default `out/js` |
| without `main`, a library | every module of the package that exists for `js` | nothing is written. A library is installed with its sources, and the program that uses it is compiled with them. |

The output of an earlier build is replaced. A folder that has no `manifest.json` of a build is not touched, and the command ends with an error. The new folder is complete before the old one is moved away.

**Without `build`**, `FILE` is the only source that is given, and the exported functions of a library are for a caller in JavaScript. If the folder has a `tsonic.json`, that file says where its sources are. Without one, the sources are in the folder itself and the only target is `js`.

Every other source is read when a module imports it. There is no list of sources, and an argument that is left over is an error.

**`tsonic.json`.** The fields are those of part 13, section 3.

| Field | Here |
| --- | --- |
| `name`, `main`, `targets`, `source`, `files` | as described there. `files` is any path with `{path}` and `{target}`, each once. |
| `output` | a folder inside of the package, for all targets or for one: `"targets": { "js": { "output": "build" } }`. It must not contain the sources. |
| settings of `js` | only `output`. Any other field is an error. Those of other targets are not read. |
| `native`, `ambient` | see section 9 |

## 2. Files

| File | Owns | Excludes |
| --- | --- | --- |
| cli/driver.js | the arguments, the order of the steps, the exit code | finding a file |
| cli/collect.js | making a project and the rounds of questions and answers | files, npm |
| cli/sources.js | the package of the command, its roots, the answers of `collect` for files on the disk, and what to write instead of the path of a target's file. It reads each file once. | the order of the rounds |
| cli/project.js | the limits of the command, one module with its contract, a position in the program, a binding | which modules there are |
| cli/package.js | `tsonic.json`: its fields and their form | the files of a module |
| cli/files.js | the file of a module for this target, the module of a file, all modules of a package | library names |
| cli/libraries.js | the installed Tsonic libraries of a package, which of them a name belongs to, and which module it means | libraries without Tsonic source |
| cli/npm.js | the question to the [reader](libraries.md), and for each name its module or the reason that it has none | types |
| cli/support.js | what the compiler can take today, and an answer of the reader without the rest | the calls |
| cli/describe.js | an answer of the reader as calls of the frontend | reading types |
| cli/links.js | the table from an id to the import and the form of the call, and the comparison with the program | emitting a call |
| libraries/package.mjs | the package a file belongs to, and the identity of an installed package | names of modules |

`collect` gets three functions as an input and does not know where the answers come from. So the scripts that build the compiler use it as well, with other functions. `collect`, `describe` and `project` import nothing from npm, because the compiler has to be built where there are no packages ([rebuild.md](../rebuild.md)).

## 3. One project

| Step | Functions of the frontend |
| --- | --- |
| 1. Make the project | `createProject`, `limitSource`, `limitAnalysis`, `limitEvaluation` |
| 2. Add the roots | `addModule`, `nameModule`, `restrictModule`, the functions for a contract, `addRoot` |
| 3. Ask and answer in rounds | `wantedModules`, then the answers of section 4 |
| 4. Describe libraries | the functions of section 7, then `mapModule` |
| 5. Check | `checkSource` |
| 6. Emit | `createOptions`, `selectName`, `externals`, the comparison of section 8, `bindExternal`, `emitJavaScript` |

The backend takes part in step 6 only. It gets the checked program and does not know in which rounds its modules came.

**The state.** `open` means that there are questions. With `complete` and `stopped` the rounds end and step 5 follows. Step 4 is part of the last round. After `stopped`, `checkSource` says what is wrong: a finding in a source, a wrong input, or a limit. So there is one place that reports, and nobody else tests for errors of the program.

## 4. A round

`wantedModules` gives all open questions. Each round answers them in their order:

| Row | Found | Answer |
| --- | --- | --- |
| `path` is a text | a file | `addModule`, `nameModule` with the logical path and the path that messages show, and `restrictModule` if there is only a file for `js` |
| | no file | `answerMissing` (LINK01) |
| `path` is `null`, the name belongs to an installed Tsonic library | its module | the module is added as above if it is not there yet, then `mapModule` |
| | the library does not have the module, or is not made for `js` | `answerUnknown` with this reason (LINK07) |
| `path` is `null`, no Tsonic library has the name | | none in this round |

A new source can ask for more, so this is repeated until a round has no answer. Then the open questions are exactly the names for npm, and each of them has all names that the whole program uses. Only then is the reader asked, once, with all rows and with `spelledMembers`. It answers each name with a described module or with a reason. All modules are described first, then each name is mapped or answered with `answerUnknown`. This brings no new source, so the next state is `complete`.

Example: `main.ts` imports `./text` and `node:fs`, `text.ts` imports `acme/words` and `node:fs`.

| Round | Questions | Answers |
| --- | --- | --- |
| 1 | `text.ts`, `node:fs` with `readFileSync` | `text.ts` is added |
| 2 | `node:fs` with `existsSync readFileSync`, `acme/words` | `words.ts` of `acme` is added and mapped |
| 3 | `node:fs` with `existsSync readFileSync` | none, so the reader is asked for `node:fs` with both names |

A name that no Tsonic library has is not looked up again in the next round.

**The scripts for the compiler** give every file of the compiler as a root, so that all bodies are checked. The files are listed in the exported frontend and in the folder `src` of this repository. No path is open then. The only names are `@folder/name`, which mean a file of the frontend, and `mapModule` answers them in the first round.

## 5. The file of a module

The compiler asks with the logical path, for example `text/words.ts`, for `./text/words`, `./text/words.ts` and `./text/words.js`. The path counts from the folder with the sources of the package. The command looks at two files: the one for `js` and `text/words.ts`. The pattern `files` says where the one for `js` is.

| `files` | File for `js` |
| --- | --- |
| `{path}.{target}`, the default | `text/words.js.ts` |
| `{target}/{path}` | `js/text/words.ts` |

| Files | Answer |
| --- | --- |
| only `words.ts` | this file |
| only the one for `js` | this file, and `restrictModule` (LINK09 in a module for all targets) |
| both | the command ends with an error, see section 9 |
| none, or a folder with this name | `answerMissing` |

- **The file of a target stands for the original.** The key and the logical path of the module are `text/words.ts` in every case, so its relative imports start at the place of the original. In `js/text/words.ts`, `./shared.ts` is `text/shared.ts` and `../main.ts` is `main.ts`. Messages show the file that was read, from the folder of the command.
- **Editors.** TypeScript finds the same files with these settings in `tsconfig.json`: for `{path}.{target}` it is `"moduleSuffixes": [".js", ""]`, and for `{target}/{path}` it is `"rootDirs": ["src", "src/js"]`. The second one treats both folders as one, so a relative import in `src/js/text` also finds files in `src/text`.
- **A path that names the file of a target**, such as `./words.js.ts` or `../js/text/words.ts`, is `answerMissing`. The compiler reports LINK01, and the command adds what to write instead: `Write ./words.ts, …`. It finds this from the module and the text of the finding, so it needs nothing from the compiler.
- A library that is made for several targets has no file for one target. If it does, the command ends with an error.
- The command never reads more than 64 MiB. The size of a file is tested before it is read.

**All modules of a package**, for `build` of a library: every file with the ending `.ts` below the folder with the sources, except in folders with the name `node_modules`, in those that begin with a point, and in the output. A file for `js` counts as its original, and a file for another target does not count.

## 6. Names of installed Tsonic libraries

1. The package that asks has a `package.json`. Its `dependencies`, `optionalDependencies` and `peerDependencies` are looked up in the folders `node_modules` from the package upwards, as Node does it. For the package of the command, `devDependencies` count too. No folder is searched.
2. One with a `tsonic.json` is a Tsonic library. The `name` in this file decides what an import means, not the name of the package in npm.
3. `acme` covers `acme` (`index.ts`) and `acme/files` (`files.ts`). `node:` covers `node:fs` (`fs.ts`).
4. If two libraries cover a name and both have the module, both are mapped, and the compiler reports LINK02. If one of them does not have it, the answer is `answerUnknown` with the names of both.
5. `tsonic` and names that begin with `tsonic/` or `tsonic:` belong to no library.
6. The instance of a package is its name in npm, its version and its place from the folder of the command. So two copies are two instances. The reader for npm makes the same text for its packages. The package of the command is called `project`.

The libraries of a package are read when it asks for the first name.

## 7. Descriptions

`describe.js` turns an answer of the reader into calls. The order is the order of the answer, so the same input gives the same calls.

| In the answer | Calls |
| --- | --- |
| a module | `describeModule` |
| a declaration | `declareItem`, and `declareMember` for each member of a class |
| `refers`, `passes` | `referTo`, `passOn` |
| `omitted` | `omitItem`, then `omittedInput` with the values of the type, or `omittedKind` |
| `facts` | the function that the row names |

**Omissions.** The reader says for each input of an omission what it can be: a list of rows, each with a type or with kinds.

| Rows for an input | Calls |
| --- | --- |
| all six kinds, or an open type | none: the input is unknown |
| one type | `omittedInput` |
| only kinds | `omittedKind` for each kind, once |
| no kind at all | `omittedInput` with `never` |
| several types, or types and kinds | several omissions. Each has one row for each input: one type, or all kinds together. The first one has the id of the omission, the others have a number behind it. |

If this gave more than 16 omissions, an input with several rows gets the kinds of all its rows instead. Kinds only rule out, so this can refuse a call that is right (LINK10), but it never lets a wrong one pass. The number of inputs of something that is no function is `null`.

An export that the library does not have is not an omission. Neither declared nor omitted, it is LINK03 at its import.

**What the compiler can take today** is in one place, `support.js`:

| Field | Today | Meaning |
| --- | --- | --- |
| `descriptions` | no | The compiler has the functions of this section. If not, the reader is asked for the package of each name only, and the reason of `answerUnknown` says that the package cannot be used yet. |
| `members` | no | classes with their members, and the facts about them |
| `generics` | no | functions with type parameters |
| `names` | `string`, `float64`, `boolean`, `void`, `never`, `null`, `owned` | the names that the text of a declaration can use, besides the types that the answer declares |

A declaration that needs more is left out with the reason `not supported yet` and what is missing, for example `not supported yet: Slice`. Its inputs are known, so it rules calls out like any other omission. An input whose type cannot be written today is given by its kinds. A class that is left out covers its members. Another name for it is left out as well. So everything in the answer of the reader is either passed on or omitted with a reason, and a test counts both.

When the compiler learns more, the table changes. When it has everything, the file is removed.

## 8. Links

A link says how the output reaches a function of a library. The compiler never sees it. The table has one row for each id that was declared:

| Field | Contents |
| --- | --- |
| id, instance, module, content | the declaration: the same texts as in `declareItem` and `describeModule` |
| import | the module of npm or Node, and how the export is reached: `named`, `member` or `default` ([libraries.md](libraries.md), section 3). `null` for a member of an object. |
| form | how it is called, see below |
| owner, name | the class and the name in the library |
| inputs, result | the conversions of [libraries.md](libraries.md), section 7 |

| `form` | Call |
| --- | --- |
| `function` | `f(a, b)` |
| `method` | `self.f(a, b)`: the first input is the object |
| `static` | `C.f(a, b)` |
| `new` | `new C(a, b)` |
| `read` | `m.f`, or `self.f` |
| `write` | `m.f = a`, or `self.f = a` |
| `base` | the object itself |
| `data` | no call: how an object of a class of plain data is given to the library, as an object with the fields that are set |
| `make` | no call: the constructor of such a class. Its object is one of the program. |

**The comparison** happens after the check and before anything is written. It gets the external functions that the program can reach, `externals(program)`. For each one in a described module:

| Finding | When |
| --- | --- |
| missing | no row has its id |
| double | two rows have its id |
| old | the instance or the content is another one |
| does not fit | the number of inputs differs, or the program passes a loan for change |
| cannot be loaded | the output is in a place from which the name of the import leads to another copy of the package |

One finding is enough: nothing is written then, and all of them are printed with the code `JS_PROVIDER`. A row that the program does not reach is no error. An external function in a file has a contract and a provider as before.

`ExternalSite` has the instance of its module for this. The comparison also needs the id of the declaration, from `External.rules.id`, and the content of the module. This version of the compiler has neither in `Program`. The two fields are added with them.

## 9. What is not there yet

| Missing | What happens now |
| --- | --- |
| `describeModule` and the functions after it | `descriptions` in section 7 is off. The code of sections 7 and 8 is tested with a stand-in that records the calls. It has not run with the compiler. |
| `External.rules.id` and the content of a module in `Program`, and calls with their conversions in the output (`emit/library` in [values.md](values.md)) | The comparison is not called by the command. A described function cannot be emitted. |
| `addForm` (LINK08) | A module with a file for `js` and one for all targets is an error of the command. If the command took one of the two, nobody would compare them. |
| `useAmbient` | `ambient` with a name in it is an error of the command, which names it |
| native files | Contracts and providers are files that the caller writes, for the modules of the package of the command. Another pattern for `native` is an error, because it would have no effect. |

A contract for a module that the program does not import is an error, so a wrong path is always reported.

## 10. Tests

    test/
      collect.test.mjs        the rounds, with files in folders and with packages in node_modules
      build.test.mjs          `build`: settings, patterns, output, libraries, hints
      describe.test.mjs       the calls for an answer and the comparison of links, with a stand-in for the compiler
      cli.test.mjs            manifests, publishing, the declarations of the package

`collect.test.mjs` runs the rounds with the real functions of the frontend and records what is read. It has a case for each row of the tables in sections 4 to 6, and it gives the question for npm to the reader itself. The tests of whole programs go through the command.

The stand-in in `describe.test.mjs` keeps the rules of part 11 that a target can break: an id is used once and declared before a fact or an omitted input names it, an input has a type or kinds, no kind comes twice, a member follows its class, every operation has `requires` and `thread`, every lent input that is no plain value has `escapes`. It runs with the support of today and with everything switched on.
