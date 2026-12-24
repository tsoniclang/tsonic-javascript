# Work

What is left to do in this repository. The design does not depend on this page.

## 1. Slices

After these slices the backend is complete. Each one is a commit of its own, with its design, its code and its tests. The sizes are lines of code without tests.

| | Contents | Files | Tests | Size | Needs |
| --- | --- | --- | --- | --- | --- |
| 1 | `node:` is always our library ([part 6](design/lld/06-libraries.md#2-finding)) | `libraries/find.mjs`, `scripts/first-command.mjs`, README | `npm`, `libraries`, `node-types`, `describe`, `library-links` | 10 | the libraries of `@tsonic/node-js` |
| 9 | what a new user does, on each Node ([release.md](release.md)) | `scripts/release.mjs` | the script itself | 80 | |

## 2. Corrections of the code

| File | Today | Design |
| --- | --- | --- |
| `emit/place` | the value of a constant of a module that only is read is written in place if its type can change | the binding of the constant, for each constant that is only read |

## 3. Risks

- **A later version of Unicode in Node** gives `upper` and `lower` more letters than the language has. `test/letters.test.mjs` fails then ([part 2](design/lld/02-values.md#7-text-and-positions)).
- **The order in which TypeScript takes signatures** is repeated in `libraries/signatures.mjs`. A new version of TypeScript can change it. The version is fixed in `package.json`.
