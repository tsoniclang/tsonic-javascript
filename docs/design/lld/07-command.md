# 7. Command

What the target `js` adds to the command line of the shared compiler.

The command line is written in Tsonic in the folder `command` of the repository `tsonic`. [Part 21](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/21-command.md) of its design has the commands, the settings, the rounds in which sources are found, and the interface `Target`. The rules for packages, files and names are in [part 13](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/13-modules.md). This file says what this repository adds.

## 1. Files

| File | Owns | Excludes |
| --- | --- | --- |
| `main` | the start | everything else |
| `target` | which file answers which question of the command | the answers |
| `settings` | `worker`, `exports` | `output`, which every target has |
| `describe`, `links` | one call for each word of a step | the form of the answer in JavaScript |
| `maps` | the text of a source map ([part 9](09-source-maps.md#3-files-of-the-output)) | the mappings |
| `manifest` | the fields of `manifest.json` and texts in it | what is exported |
| `reader.mjs` | what only Node can do: `package.json`, the compiler of TypeScript, how the output imports a native file | the calls of the frontend and the backend |
| `steps.mjs` | the order of the steps, and the comparison of a library with the one that was described | reading types |
| `support.mjs` | what is left out with the reason `not supported yet` | the steps |
| `create` | the files of `new` | |

For a fixed field of a data class the reader reports the form of the value as `text`, `number`, `truth` or `null`. The command adds the corresponding field to the link. A required field whose value is `null` has a name and no input from the program. It is present on the object that the package receives.

## 2. Settings

| Field | Default | Meaning |
| --- | --- | --- |
| `worker` | `false` | values can be posted to other threads ([part 5](05-tasks-and-threads.md#10-threads)) |
| `exports` | none | functions that JavaScript calls: for each file a list of names. The path is that of the module, so it is `src/greet.ts` also if `src/greet.js.ts` is in force. Only a package without `main` can have it. |
| `output` | see part 13 | |

    { "targets": { "js": { "exports": { "src/greet.ts": ["greet", "leave"] } } } }

## 3. New packages

`tsonic-js new` makes a package of its own or adds the files of this target to one. The common files come from the shared command. `create` gives `package.json`, which says that the package is a module of JavaScript, and `tsconfig.json`, with which an editor opens a file for this target (`render.js.ts`) before the common one.

## 4. Check and build

- `check` finds everything that `build` finds, and writes nothing.
- The rounds in which sources are found, the comparison of a folder with what would be written, and the exchange of the output folder are in part 21 of the specification.
- `target` asks the backend with `emitJavaScript`. When the emission has an internal error, the adapter calls `output.fail` with its message and cause, then returns so the command reports a compiler defect and exits with 3. A refusal of the program has a code of [section 5 of the high-level design](../HLD.md#5-limits-and-refusals) and is printed like one of the frontend. Nothing is written then.
- `build` does not run the output. It ends with the command that starts it: `node out/js/start.mjs`.

## 5. Manifest

`manifest.json` lists what a caller has to know: the exported functions with their modules and the conventions of their inputs, and the functions of libraries and native files that the output uses. `project/manifest` has the data ([part 1](01-output.md#9-files-of-a-build)), and `command/manifest` writes the text.

Every text in the manifest follows JSON string rules. Prefix quotes and backslashes with a backslash. Write each control code from 0 through 31 as `\u00` and two hexadecimal digits. A single table of the sixteen digits serves all escapes. Preserve all other characters, including those outside the basic multilingual plane.

## 6. How the command is built

The program consists of the frontend, `src`, `command` of `tsonic` and `command` of this repository. `commandSources` in `scripts/command-package.mjs` has this list. A name `@folder/name` is a path there. It is one library with these exports: `main` of `command/main.ts`, and the functions of `index.ts` of the frontend and of `src/index.ts`. So the command and the programming interface are the same modules, and the frontend is in the package once.

| Build | By | Result |
| --- | --- | --- |
| the first compiler | the installed release 0.2.0, from the frontend and `src` | a folder in `.temp`. Nothing of it is in the package. |
| the package, a part of `npm run build` | the first compiler, with `scripts/first-command.mjs`. It knows all files, so it has no settings, no patterns and no search. | `dist/compiler` |
| by the command itself, a test | `node scripts/command-package.mjs FOLDER` writes the same sources as one package, with the exports in `tsonic.json`, and `tsonic-js build` builds it | the same modules as in `dist/compiler`. The build of the package writes no source maps, because the archive has no sources, and it names the native files and the sources of `@tsonic/node-js` from another folder. |

The names that are exported are in `compiler/target.d.ts` and in the declarations of the frontend. Beside `dist/compiler` the build writes three files with a fixed form:

| File | Contents |
| --- | --- |
| `dist/start.mjs` | what `project/start` writes for a program: it switches the source maps on, imports `main` and calls it. `bin` in `package.json` names it. |
| `dist/index.js`, `index.d.ts` | the functions of the interface under their names, from the modules that `manifest.json` names |

The native files are used in place. So `dist/compiler` refers to `../../command/reader.mjs` and to `./platform.mjs`, and `@tsonic/node-js` is a dependency of this package.

`scripts/project.mjs` is what the scripts need to compile sources that they know: a project from files in memory, the rounds of questions, the rules of functions, and writing the output. A finding ends the script. It gets the functions of the compiler as an input, so it works with any generation of it. It imports nothing from npm, because the compiler has to be built where there are no packages ([rebuild.md](../../rebuild.md)).

The archive for npm has `dist`, `libraries` and the three native files of `command`. The sources and `scripts` are not in it.

### The compiler as a project

The compiler as a project selects the functions of `index.ts` of the frontend and of `src/index.ts`. Its functions without a body are linked in the form `native` to `./platform.mjs`. The exported frontend, `project.json`, names them and says how they behave, in the form of a file with rules ([part 6](06-libraries.md#8-native-files)). The name and `arity` of each one are compared with the function that the platform has, and the text with the rules is compared with a digest in `runtime/node.json`.

### Scripts

| File | Owns |
| --- | --- |
| scripts/build.mjs, target.mjs | building the package with the two builds of [section 6](#6-how-the-command-is-built): `dist` has the compiled files in `dist/compiler`, the runtime files in `dist/runtime` and the files with a fixed form. Only `target.mjs` has the form in which that compiler takes the functions on text. |
| scripts/command-package.mjs, first-command.mjs | the sources of the command, and its first build ([section 6](#6-how-the-command-is-built)) |
| scripts/project.mjs | a project of files that a script knows, its check, and writing an output |
| scripts/platform/target-sources.mjs | the files of this repository as input of a compiler: every `.ts` file in `src` in the order of its path, the external functions on text with their rules, and the files of the frontend that they import as `@folder/name` |
| scripts/compiler/compiler-project.mjs | the compiler as a project: the exported frontend, and this repository if it is wanted. All files are roots. |
| scripts/compiler/generate.mjs | emitting the compiler with its platform |
| scripts/compiler/build-frontend.mjs, check-frontend.mjs | the commands of [rebuild.md](../../rebuild.md): the first uses the installed package, the second an emitted compiler |
| scripts/compiler/load-compiler.mjs | the functions of an emitted compiler, by its manifest |
| scripts/pattern-reader.mjs, join.mjs | `runtime/reader.mjs`: the reader of patterns of the frontend, compiled by the compiler that was just built, and several modules joined into one file ([part 4](04-functions.md#13-regular-expressions)) |
| scripts/platform/files.mjs, scripts/platform/verify.mjs | comparing the platform files with `runtime/node.json`, and showing that loading them does nothing |
| scripts/release.mjs | the archives of a release and their check ([release.md](../../release.md)) |
| scripts/platform/inputs.mjs | the files that the build reads, also those of the frontend and of `node-js` |
| scripts/check-dist.mjs | that `dist` was built from these files, before packing |

## 7. Tests

Every test of a whole program starts the command of `dist`. `faults.mjs`, which makes the calls that change files fail, refuses every path outside of the temporary folder of the case.

The proof that the command builds itself is in [section 6](#6-how-the-command-is-built): the output is the same as that of the build after it. The files of the tests are in [part 8](08-tests.md#1-files).
