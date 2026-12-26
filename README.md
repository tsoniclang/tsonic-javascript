# Tsonic for JavaScript

This package compiles [Tsonic](https://github.com/tsoniclang/tsonic) to JavaScript modules for Node. It has the command `tsonic-js` and a programming interface. It depends on `typescript`, which it uses to read the declarations of libraries.

Tsonic is a language with the syntax of TypeScript, fixed-width numbers and ownership. The [handbook](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/README.md) describes it.

## Fixed sizes

The compiler works out [array sizes and static arguments](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/compile-time/static.md) before emission. A construction can use an expression such as `new int32[twice(4)]()`. In a type or between angle brackets give the calculation a name.

## Tasks

Async functions return native promises. Await a result once. A [call as a statement](docs/design/lld/05-tasks-and-threads.md#4-await) hands its task to the background. A known ordinary loss of an owned task is an error. See [the limits of cancellation](docs/design/lld/05-tasks-and-threads.md#6-closing) and [async iteration](docs/design/lld/05-tasks-and-threads.md#8-async-sequences).

## Compile a function

Version 0.3.0 supports only Node 26, starting with 26.13.1. Node 22 and 24 are no longer supported.

```sh
npm install --save-dev @tsonic/javascript
```

Save this as `src/tick.ts`:

```ts
export class Pixel {
    red: int32;
    constructor(red: int32) { this.red = red; }
}

function advance(target: mut<int32>): void {
    target += 1;
}

export function tick(pixel: mut<Pixel>): int32 {
    advance(pixel.red);
    return pixel.red;
}
```

`tsonic.json` names the functions that JavaScript calls:

```json
{ "targets": { "js": { "exports": { "src/tick.ts": ["tick"] } } } }
```

```sh
npx tsonic-js build
```

The compiler reads the files that the named one imports, such as `./color.ts`, and the installed libraries that are written in Tsonic. The libraries [`@tsonic/node-js`](https://github.com/tsoniclang/node-js) and [`@tsonic/globals-js`](https://github.com/tsoniclang/globals-js) have the modules of Node and `console`, `Math`, `Date` and more. Every name with `node:`, such as `node:fs`, means `@tsonic/node-js`. A name without it, such as `fs`, means the module of Node itself, and for it and for packages of npm the compiler reads the types: `import { readFileSync } from "fs"` needs the package `@types/node`. What such a library has and Tsonic cannot use, for example a function whose result is a tuple, is refused at the use with `LINK10` and the reason. A small native file can wrap an operation with no usable declaration. The compiler makes no promise about any particular package or its behavior when loaded or called.

The folder `out/js` has the module and `manifest.json`, which names the exported functions. Save this as `call.mjs` and run it with `node call.mjs`:

```js
import { readFileSync } from "node:fs";

const url = new URL("./out/js/manifest.json", import.meta.url);
const { entries } = JSON.parse(readFileSync(url, "utf8"));
const { module, name } = entries.find(entry => entry.name === "tick");
const library = await import(new URL(module, url));
const pixel = { red: 41 };
console.log(library[name](pixel), pixel.red);   // 42 42
```

| Chapter | Contents |
| --- | --- |
| [Installing and running](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/start/install.md) | the command, programs, functions for JavaScript |
| [Calling Tsonic from JavaScript](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/modules/embedding.md) | how values are passed, tasks, sequences, errors, workers |
| [External functions](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/modules/external.md) | using functions of the platform in Tsonic |
| [Compiler errors](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/reference/errors.md) | all codes |

[`examples/`](examples/) has 19 small programs.

## Build a program

```sh
npx tsonic-js new
npx tsonic-js build
node out/js/start.mjs
```

`new` writes `src/main.ts` with the function `main`, and this `tsonic.json`:

```json
{
    "main": "src/main.ts",
    "targets": ["js"]
}
```

`npx tsonic-js check` finds all errors and writes nothing. The output is in `out/js`, or in the folder that the field `output` names, and replaces that of the last build. A library for Tsonic has no `main`. It is checked, and installed with its sources. [Installing and running](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/start/install.md) has more about each of them, and [the design of the command](docs/design/lld/07-command.md) the fields for JavaScript.

## Use it from a program

```js
import * as js from "@tsonic/javascript";

const project = js.createProject(false);
js.limitSource(project, 8, 65536, 10000, 20);
js.limitAnalysis(project, 256, 1000000, 256);
js.limitEvaluation(project, 10000, 64, 1000000);
const text = "export function answer(): int32 { return 42; }";
js.addModule(project, "demo", "example.ts", new TextEncoder().encode(text));
js.addRoot(project, "demo", "example.ts");
const { program, diagnostics } = js.checkSource(project);
if (program === null) throw new Error(diagnostics.map(row => row.code).join(" "));

const options = js.createOptions(false);
js.selectName(options, 0, "answer");
const output = js.emitJavaScript(program, options);
if (output.diagnostic !== null) throw new Error(output.diagnostic.message);
for (const { path, text } of output.project.files) console.log(path, text.length);
```

Nothing is read from disk or written to it. If a module imports another one, `wantedModules(project)` says which modules are missing. Add them, or say with `answerMissing` and `answerUnknown` that there are none or with `answerSeveral` that several libraries have the name, and ask again until its `state` is not `open`. [The design of the command](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/21-command.md#6-collecting) shows the steps. The types say what each function takes. The first half describes a project from top to bottom, and [its guide](https://github.com/tsoniclang/tsonic/blob/main/docs/guide/frontend.md) shows every function with an example. A check has a `program`, an `issue` of the input, a list of `diagnostics`, or a `limit` that was reached. For the second half:

- `createOptions(worker)` begins the choice of what to emit. For a library, `selectName(options, root, name)` selects an exported function of a module. The root is the position of the module in `programModules(program)`. For an application nothing is selected.
- If several functions have the same exported name, `selectEntry(options, entry)` selects one by its position in `programEntries(program)`.
- `externals(program)` lists the functions without a body, and `linkFunction` says which export of which module one of them is, by its id. The compiler never runs it. [Its design](docs/design/lld/01-output.md#8-selection) has the forms of a link.
- `output.project` has the `files`, each with its text, the path of its source and the field `mappings` of a source map, the `exports` with the way each parameter is passed, the `bindings`, the `launcher` of an application, and in `runtime` the names of the files that must be copied from `dist/runtime` of the package into the folder `runtime` beside the output.
- `output.diagnostic` is set if the target cannot emit the program. It has a `code`, a `message` and the `site`: the package, the module and the offset in its text, or `null` if the options are the cause.

A checked program belongs to the compiler that made it. Use one copy of this package for both steps.

## Build and test

Put the repositories [`tsonic`](https://github.com/tsoniclang/tsonic) and [`node-js`](https://github.com/tsoniclang/node-js) beside this one and build `tsonic` first. The archive installation was tested with [tsonic `f7b831b2eb`](https://github.com/tsoniclang/tsonic/tree/f7b831b2eb6148515f61e49ceabfcee1bd98af31) and [node-js `245eb5ce70`](https://github.com/tsoniclang/node-js/tree/245eb5ce70285f685961a0cc22002376f298de7f). Linux x64 and Node 26.13.1 are needed. The tests also need a C compiler named `cc`.

```sh
(cd ../node-js && npm ci --ignore-scripts)
npm ci --ignore-scripts
npm test
```

`node-js` is a link here, so npm does not install its dependency `@types/node` for it. The first line does.

| Document | Contents |
| --- | --- |
| [Rebuilding](docs/rebuild.md) | building the compiler with its own output and comparing the results |
| [Publishing](docs/release.md) | the packages, their archives and the order |
| [Cost](test/cost/README.md) | the time and memory of the output, compared with handwritten JavaScript |
| [Comparison](test/replay/README.md) | what the released compiler does with whole programs, and how to compare a compiler with it |

## Limits

- The output runs in Node. Browsers have not been tested.
- There are no type declarations for the output.
- The full tests run on Linux x64. The release host uses Node 26.13.1.

## License

See [LICENSE](LICENSE).
