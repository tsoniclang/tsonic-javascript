# The target `js` of the command

The command line is written in Tsonic in the folder `command` of the repository `tsonic`. [Part 21](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/21-command.md) of the design has its commands, its files and the interface `Target`. This file says what this repository adds.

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
        reader.mjs          npm and Node: packages, the reader, the names that a native file exports
        reader.rules.json
        steps.mjs           an answer of the reader and its links as steps
        support.mjs         what the compiler can take from the reader today

| File | Owns | Excludes |
| --- | --- | --- |
| `main` | the start | everything else |
| `target` | which file answers which question of the command | the answers |
| `settings` | `worker`, `exports` | `output`, which every target has |
| `describe`, `links` | one call for each word of a step | the form of the answer in JavaScript |
| `manifest` | the fields of `manifest.json` and texts in it | what is exported |
| `reader.mjs` | what only Node can do: `package.json`, the compiler of TypeScript | the calls of the frontend and the backend |
| `steps.mjs` | the order of the steps | reading types |
| `support.mjs` | what is left out with the reason `not supported yet` | the steps |

## 2. The settings of `js`

| Field | Default | Meaning |
| --- | --- | --- |
| `worker` | `false` | the output can start threads |
| `exports` | none | functions that JavaScript calls: for each file a list of names. Only a package without `main` can have it. |
| `output` | see part 13 | |

    { "targets": { "js": { "exports": { "src/greet.ts": ["greet", "leave"] } } } }

## 3. The reader

The reader for npm needs the compiler of TypeScript, so it is a native file. Its answer has many small rows of different forms, and a description of such objects is not possible yet. So it gives them one after the other: `next()` goes to the next step, `word()` is its name and `text(i)`, `number(i)`, `truth(i)` are its values. A step is one call of `Answer` or of the backend and has its name. `describe.ts` and `links.ts` make the call. A word that they do not know is a defect and ends the command.

| Steps for | Words |
| --- | --- |
| the description | `module`, `item`, `type`, `member`, `refer`, `pass`, `fact`, `writes`, `calls`, `requires`, `thread`, `contains`, `allow`, `omit`, then `call`, `input`, `kind`, `alternative`, `value` and `end` for an omission with inputs, and `found`, `missing` for each name |
| the links | `function`, `static`, `value`, `object`, `field`, `fixed`, and `refuse` |

TypeScript is loaded at the first question and not at the start. A program without a library of npm and without native files does not pay for it.

## 4. What is built

The program consists of the frontend, `src`, `command` of `tsonic` and `command` of this repository. `scripts/command-project.mjs` has this list for the first build. The native files are used in place, so the output of the build stands in `dist/command` and refers to `../../command/reader.mjs`.

`bin` of the package is `dist/command/start.mjs`.

## 5. Tests

`test/command.test.mjs` runs the cases in `command/contract` of `tsonic`, and packages with libraries of npm, native files, exports for JavaScript, a worker, and `new` followed by `check`.

It also builds with a failure at every call that changes files (`test/command/faults.mjs`), with several builds at once, and with files of settings at their limits. `faults.mjs` refuses every path outside of the temporary folder of the case.
