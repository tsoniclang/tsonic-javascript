# Work

What is left to do in this repository. The design does not depend on this page.

## 1. Slices

The backend is built ([high-level design, section 6](design/HLD.md#6-state)). Two pieces wait for the decisions of [section 7](design/HLD.md#7-open-decisions) there, or for a measurement:

| | Contents | Done when | Needs |
| --- | --- | --- | --- |
| 1 | the release of long chains in a loop | a chain of 1,000,000 nodes is released, and the measured loops are not slower | the answer to question 1 |
| 2 | the measurements of [section 3](design/measurements.md#3-not-measured) | each has a row with a program in `test/cost` | |

## 2. Corrections of the code

| File | Today | Design |
| --- | --- | --- |
| `project/launcher` | name of the file | `project/start`, the common name |
| `layout/thread` | name of the file | `layout/counts`, the common name |

A renamed file changes the list of [part 1](design/lld/01-output.md#1-directory-structure) in the same commit, and `test/structure.test.mjs`, which names `layout/thread.ts`.

## 3. Wishes for the shared compiler

| Id | Question | Needed for | Answer |
| --- | --- | --- | --- |
| S6 | the choice of releases, the comparison of links and the runner of the shared cases, which are here | the other targets, so that they need no second copy | in [part 0 of the specification](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/00-core-and-program.md#answers-that-the-next-backends-need), to be moved |
| S9 | releases that come back to the same type | slice 1 | groups by ownership are built; the rest waits for the decision |
| | whether a position belongs to the text that it is used with | the check of a position can be left out ([part 2](design/lld/02-values.md#7-text-and-positions)) | not described yet |

The ids are those of `tsonic-mojo`.

## 4. Risks

- **A later version of Unicode in Node** gives `upper` and `lower` more letters than the language has. `test/letters.test.mjs` fails then ([part 2](design/lld/02-values.md#7-text-and-positions)).
- **The order in which TypeScript takes signatures** is repeated in `libraries/signatures.mjs`. A new version of TypeScript can change it. The version is fixed in `package.json`.
