# The command and the files of a project

How the command `tsonic-js` finds the sources of a program, and how the command, the scripts and the backend use the functions of the frontend for it. The rules for packages, files and names are in [part 13](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/13-modules.md) of the design of the frontend, the functions in [part 11](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/11-interface.md).

The folder `command` of the repository `tsonic` will do this for every target, written in Tsonic. The files `package`, `files`, `libraries` and `collect` below have the same tasks and names as there. They are removed when `command` exists, and so is `sources`. `npm` and `driver` stay with this target.

## 1. The command

    tsonic-js [--worker] [--diagnostics COUNT] [--contracts FILE] [--providers FILE] --out DIR
              (--app FILE | --library FILE --export NAME ...)

`FILE` is the only source that is given. Every other source is read when a module imports it. There is no list of sources, and an argument that is left over is an error.

The folder in which the command runs is the package. If it has a `tsonic.json`, that file says where its sources are. Without one, the sources are in the folder itself and the only target is `js`.

## 2. Files

| File | Owns | Excludes |
| --- | --- | --- |
| cli/driver.js | the arguments, the order of the steps, the exit code | finding a file |
| cli/collect.js | making a project and the rounds of questions and answers | files, npm |
| cli/sources.js | the package of the command, its root, and the answers of `collect` for files on the disk. It reads each file once. | the order of the rounds |
| cli/project.js | the limits of the command, one module with its contract, a position in the program, a binding | which modules there are |
| cli/package.js | `tsonic.json`: its fields and their form | the files of a module |
| cli/files.js | the file of a module for this target, and its bytes | library names |
| cli/libraries.js | the installed Tsonic libraries of a package, which of them a name belongs to, and which module it means | libraries without Tsonic source |
| cli/npm.js | the question to the [reader](libraries.md) and the reasons for names that have no module | types |
| libraries/package.mjs | the package a file belongs to, and the identity of an installed package | names of modules |

`collect` gets three functions as an input and does not know where the answers come from. So the scripts that build the compiler use it as well, with other functions. `collect` and `project` import nothing from npm, because the compiler has to be built where there are no packages ([rebuild.md](../rebuild.md)).

## 3. One project

| Step | Functions of the frontend |
| --- | --- |
| 1. Make the project | `createProject`, `limitSource`, `limitAnalysis`, `limitEvaluation` |
| 2. Add the roots | `addModule`, `nameModule`, `restrictModule`, the functions for a contract, `addRoot` |
| 3. Ask and answer in rounds | `wantedModules`, then the answers of section 4 |
| 4. Check | `checkSource` |
| 5. Emit | `createOptions`, `selectName`, `externals`, `bindExternal`, `emitJavaScript` |

The backend takes part in step 5 only. It gets the checked program and does not know in which rounds its modules came.

**The state.** `open` means that there are questions. With `complete` and `stopped` the rounds end and step 4 follows. After `stopped`, `checkSource` says what is wrong: a finding in a source, a wrong input, or a limit. So there is one place that reports, and nobody else tests for errors of the program.

## 4. A round

`wantedModules` gives all open questions. Each round answers them in their order:

| Row | Found | Answer |
| --- | --- | --- |
| `path` is a text | a file | `addModule`, `nameModule` with the logical path and the path that messages show, and `restrictModule` if there is only a file for `js` |
| | no file | `answerMissing` (LINK01) |
| `path` is `null`, the name belongs to an installed Tsonic library | its module | the module is added as above if it is not there yet, then `mapModule` |
| | the library does not have the module, or is not made for `js` | `answerUnknown` with this reason (LINK07) |
| `path` is `null`, no Tsonic library has the name | | none in this round |

A new source can ask for more, so this is repeated until a round has no answer. Then the open questions are exactly the names for npm, and each of them has all names that the whole program uses. Only then is the reader asked, once, with all rows and with `spelledMembers`. Its answers bring no new source, so the next state is `complete`.

Example: `main.ts` imports `./text` and `node:fs`, `text.ts` imports `acme/words` and `node:fs`.

| Round | Questions | Answers |
| --- | --- | --- |
| 1 | `text.ts`, `node:fs` with `readFileSync` | `text.ts` is added |
| 2 | `node:fs` with `existsSync readFileSync`, `acme/words` | `words.ts` of `acme` is added and mapped |
| 3 | `node:fs` with `existsSync readFileSync` | none, so the reader is asked for `node:fs` with both names |

A name that no Tsonic library has is not looked up again in the next round.

**The scripts for the compiler** give every file of the compiler as a root, so that all bodies are checked. The files are listed in the exported frontend and in the folder `src` of this repository. No path is open then. The only names are `@folder/name`, which mean a file of the frontend, and `mapModule` answers them in the first round.

## 5. The file of a module

The compiler asks with the logical path, for example `text/words.ts`, for `./text/words`, `./text/words.ts` and `./text/words.js`. The path counts from the folder with the sources of the package. The command looks at two files: `text/words.js.ts` and `text/words.ts`.

| Files | Answer |
| --- | --- |
| only `words.ts` | this file |
| only `words.js.ts` | this file, and `restrictModule` (LINK09 in a module for all targets) |
| both | the command ends with an error, see section 7 |
| none, or a folder with this name | `answerMissing` |

- The key and the logical path of the module are `text/words.ts` in every case. Messages show the file that was read, from the folder of the command.
- A logical path that names the file of a target, such as `words.js.ts`, is `answerMissing`.
- A library that is made for several targets has no file for one target. If it does, the command ends with an error.
- The command never reads more than 64 MiB. The size of a file is tested before it is read.

## 6. Names of installed Tsonic libraries

1. The package that asks has a `package.json`. Its `dependencies`, `optionalDependencies` and `peerDependencies` are looked up in the folders `node_modules` from the package upwards, as Node does it. For the package of the command, `devDependencies` count too. No folder is searched.
2. One with a `tsonic.json` is a Tsonic library. The `name` in this file decides what an import means, not the name of the package in npm.
3. `acme` covers `acme` (`index.ts`) and `acme/files` (`files.ts`). `node:` covers `node:fs` (`fs.ts`).
4. If two libraries cover a name and both have the module, both are mapped, and the compiler reports LINK02. If one of them does not have it, the answer is `answerUnknown` with the names of both.
5. `tsonic` and names that begin with `tsonic/` or `tsonic:` belong to no library.
6. The instance of a package is its name in npm, its version and its place from the folder of the command. So two copies are two instances. The reader for npm makes the same text for its packages. The package of the command is called `project`.

The libraries of a package are read when it asks for the first name.

## 7. What is not there yet

| Missing | What happens now |
| --- | --- |
| `describeModule` and the functions for declarations, facts and links | The reader is asked for the package of each name. A package that it does not find has the reason of the reader. For one that it finds, the reason says that the compiler cannot take descriptions of libraries yet. |
| `addForm` (LINK08) | A module with a file for `js` and one for all targets is an error of the command. If the command took one of the two, nobody would compare them. |
| `useAmbient` | `ambient` in a `tsonic.json` is an error of the command |
| other patterns for `files` | an error of the command |
| `tsonic-js build` | The root and the output are arguments. `main`, `output` and `native` in a `tsonic.json` are checked for their form and have no effect. |
| links of a library | Contracts and providers are files that the caller writes. They are for the modules of the package of the command. |

A contract for a module that the program does not import is an error, so a wrong path is always reported.

## 8. Tests

    test/
      collect.test.mjs        the rounds, with files in folders and with packages in node_modules
      cli.test.mjs            manifests, publishing, the declarations of the package

`collect.test.mjs` runs the rounds with the real functions of the frontend and records what is read. It has a case for each row of the tables in sections 4 to 6 and for each error of section 7, and it gives the question for npm to the reader itself. The tests of whole programs go through the command.
