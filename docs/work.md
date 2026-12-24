# Work

What is left to do in this repository. The design does not depend on this page.

## 1. Slices

After these slices the backend is complete. Each one is a commit of its own, with its design, its code and its tests. The sizes are lines of code without tests.

| | Contents | Files | Tests | Size | Needs |
| --- | --- | --- | --- | --- | --- |
| 1 | `node:` is always our library ([part 6](design/lld/06-libraries.md#2-finding)) | `libraries/find.mjs`, `scripts/first-command.mjs`, README | `npm`, `libraries`, `node-types`, `describe`, `library-links` | 10 | the libraries of `@tsonic/node-js` |
| 2 | the main thread waits for a lock itself; `worker.mjs` and `launch` go away ([part 5](design/lld/05-tasks-and-threads.md#10-threads)) | `runtime/mutex-worker.mjs`, `runtime/worker.mjs`, `runtime/catalog.ts`, `project/launcher` | `thread`, `worker-locks`, `start` | -60 | |
| 3 | a method of a class of the category `value` in a native file ([part 6](design/lld/06-libraries.md#8-native-files)). Today it fails after a copy with a `TypeError`. | `command/links.ts`, `command/reader.mjs` | `foreign` | 20 | |
| 4 | source maps ([part 9](design/lld/09-source-maps.md)) | `tree/mark`, `tree/tree`, `emit/body`, `printer/mapping`, `printer/writer`, `printer/code`, `project/start` for `project/launcher`, `project/files`, `command/maps`, `index.ts`, `compiler/target.d.ts` | `source-maps` | 350 | |
| 5 | the release of long chains in a loop ([part 3](design/lld/03-loans-and-releases.md#9-deep-structures)) | `emit/unwind`, `emit/release`, `emit/closure`, `emit/table`, `runtime/release.mjs` | `chains`, `runtime`, `cost` | 250 | |
| 6 | the package is one program that our compiler builds ([part 7](design/lld/07-command.md#6-how-the-command-is-built)) | `scripts/build`, `first-command`, `command-package`, `verify-platform`, `release`, `package.json`, [rebuild.md](rebuild.md), [release.md](release.md) | `command-js`, `dist`, `exports`, `install` | -50 | 4, for the start file |
| 7 | `insert`, `append`, `replaceAll` ([part 2](design/lld/02-values.md#6-lists-and-slices)) | `emit/list`, `emit/text`, `runtime/array.mjs`, `bytes.mjs`, `text.mjs` | `elements`, `runtime`, `cases` | 80 | the operations of the core |
| 8 | a `switch` in the output ([part 4](design/lld/04-functions.md#8-control-flow)) | `tree/statement`, `printer/code`, `emit/control` | `output`, `cases`, `cost` | 150 | the `switch` over values of the frontend |
| 9 | what a new user does, on each Node ([release.md](release.md)) | `scripts/release.mjs` | the script itself | 80 | 4, 6 |

## 2. Corrections of the code

| File | Today | Design |
| --- | --- | --- |
| `layout/thread` | name of the file | `layout/counts`, the common name |
| `emit/place` | the value of a constant of a module that only is read is written in place if its type can change | the binding of the constant, for each constant that is only read |

A renamed file changes the list of [part 1](design/lld/01-output.md#1-directory-structure) in the same commit, and `test/structure.test.mjs`, which names `layout/thread.ts`.

## 3. Wishes for the shared compiler

| Id | Question | Needed for | Answer |
| --- | --- | --- | --- |
| S6 | the choice of releases, the comparison of links and the runner of the shared cases, which are here (`emit/releases`, `emit/exits`, `emit/cases`, `command/links`, `test/cases`) | the other targets, so that they need no second copy | in [part 0 of the specification](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/00-core-and-program.md#answers-that-the-next-backends-need), to be moved |
| | the place of an operation in a text of `code` is that of the `code` | slice 4 | to be written in part 23 |
| | whether a position belongs to the text that it is used with | the check of a position can be left out ([part 2](design/lld/02-values.md#7-text-and-positions)) | not described yet |

The ids are those of `tsonic-mojo`.

## 4. Risks

- **A later version of Unicode in Node** gives `upper` and `lower` more letters than the language has. `test/letters.test.mjs` fails then ([part 2](design/lld/02-values.md#7-text-and-positions)).
- **The order in which TypeScript takes signatures** is repeated in `libraries/signatures.mjs`. A new version of TypeScript can change it. The version is fixed in `package.json`.
