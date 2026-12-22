# Tsonic JavaScript target

This package checks Tsonic and emits standalone Node ESM applications
and libraries. A single linked compiler owns both operations. Its build
uses `@tsonic/host/build` from the matched frontend. A deployed compiler
or generated application needs no installed host package.

[First library](#call-your-first-library) · [Examples](#generated-projects) · [Calling convention](#calling-exports) · [Embedding](#embedding) · [Rebuild](#rebuild-the-javascript-compiler) · [Costs](test/cost/README.md) · [Limits](#limits-of-this-result)

## Call your first library

Install the prebuilt compiler in an empty directory. It includes the CLI,
the public checker and emitter APIs, and [tick.ts](examples/tick.ts).
Use Node 22.18, 24.24 or 26.13, or a later release of the same major
version. For embedding, use a regular dependency and import
`@tsonic/javascript`.

```sh
npm install --save-dev @tsonic/javascript@0.2.0
cp node_modules/@tsonic/javascript/examples/tick.ts tick.ts
npx tsonic-js --out out/pixel --library tick.ts --export tick
```

The library publishes a `manifest.json` and an ESM module. Save the
following caller as `call.mjs` next to `tick.ts` and run `node call.mjs`.

```js
import { readFile } from "node:fs/promises";

const url = new URL("./out/pixel/manifest.json", import.meta.url);
const manifest = JSON.parse(await readFile(url, "utf8"));
const entry = manifest.entries.find(item => item.name === "tick");
const library = await import(new URL(entry.module, url));
const pixel = { red: 41 };
console.log(library[entry.name](pixel), pixel.red); // Expected 42 42
```

This entry uses `Direct` for its parameter and result. The function takes
a mutable pixel, passes its red channel to a helper and reads it back.
The helper knows the field name, so the caller can supply the pixel itself.
[Levels](examples/levels.ts) makes a different decision at each call.
Its internal helper returns the quieter channel as a base plus a selector.

### Follow the implementation

| Decision | Owner |
| --- | --- |
| Choose concrete entries and their reachable dependencies | [Plan](src/plan.ts) |
| Decide when a value needs a cell or selector | [Locations](src/locations.ts) |
| Read one entry's checked uses in its own context | [Frame](src/frame.ts) |
| Lower expressions, closures and construction | [Body](src/body.ts) |
| Preserve locations and transfer ownership across calls | [Arguments](src/arguments.ts) |
| Scope releases, exits, loops and pending returns | [Statements](src/statements.ts) |
| Return files and export conventions to the host | [Emitter](src/index.ts) |

## Build and emit

For the remaining examples use sibling [frontend](https://github.com/tsoniclang/tsonic/blob/main/docs/guide/rebuild.md#starting-compiler)
and target source checkouts. Build on Linux x64 with Node 26.13.1.
The builder downloads the [0.2.0 npm tarball](https://registry.npmjs.org/@tsonic/javascript/-/javascript-0.2.0.tgz)
and checks its SHA-512 integrity before extracting the compiler. Set
`TSONIC_BOOTSTRAP` to the absolute path of that file for offline builds. A failed download or bad file stops the build.
Refresh the local development dependency after changing
`../tsonic`. All input projects use the linked compiler at runtime.

```sh
npm ci
npm run build
node dist/driver.js --out out/pixel --library examples/tick.ts --export tick
node dist/driver.js --out out/mix --library examples/mix.ts --export mix --export silence --export addTrack --export snapshot --export samples --export close
node dist/driver.js --out out/levels --library examples/levels.ts --export balance
node dist/driver.js --out out/points --library examples/points.ts --export shift
node dist/driver.js --out out/ramp --library examples/ramp.ts --export block128 --export sampleAt
node dist/driver.js --out out/geometry --library examples/geometry.ts --export areaOf
node dist/driver.js --out out/transform --library examples/transform.ts --export translate --export scale
node dist/driver.js --out out/measurement --library examples/measurement.ts --export percent
node dist/driver.js --out out/session --library examples/session.ts --export record
node dist/driver.js --out out/column --library examples/column.ts --export adjust
node dist/driver.js --out out/meter --library examples/meter.ts --export meter --export observe --export update --export read --export retain --export close
node dist/driver.js --out out/series --library examples/series.ts --export range --export offset
node dist/driver.js --out out/selector --library examples/selector.ts --export amplify
node dist/driver.js --out out/reader --library examples/reader.ts --export total
node dist/driver.js --out out/reservation --library examples/reservation.ts --export start
node dist/driver.js --worker --out out/account --library examples/account.ts --export open --export pay --export available
node dist/driver.js --worker --out out/readings --library examples/readings.ts --export sensor --export recordRaw --export calibrate --export temperature
node dist/driver.js --out out/audio --library examples/audio.ts --export balance --export amplify --export renderBlock --export sampleAt examples/levels.ts examples/selector.ts examples/ramp.ts
node dist/driver.js --out out/app --app examples/main.ts examples/tick.ts
```

Give each command a fresh output directory. Supply the root once, followed
by all other project sources under the current working directory. Repeat
`--export NAME` for additional library functions. The installed command is
`tsonic-js`.

The CLI pairs each frontend code with a [short explanation](cli/messages.js).
For instance, `DROP03` can indicate a damaged receiver or an error escaping
cleanup. Inspect the highlighted expression and related sites.
Source diagnostics use one-based lines and columns. The driver includes
the spelling, expected and actual values and related locations when the
frontend supplies them. The default budget allows 200 diagnostics. Place
`--diagnostics COUNT` before `--out` to
change the budget. A limit refusal reports the operation and its cost.

Source builds add two diagnostics after `0.2.0`. `SYN11` points to an unknown
escape such as `\q`. Write `q` for the letter or `\\q` to keep the backslash.
`SYN12` points to a return value that starts on the next line. Start a
multiline value with `return (` on one line. [Compile and run both examples](https://github.com/tsoniclang/tsonic/blob/main/docs/guide/language.md#try-both-rules)
from the [example source](https://github.com/tsoniclang/tsonic/blob/main/docs/examples/syntax.ts).

## Generated projects

Use the module named in each manifest entry. Loading an application module
leaves the application idle. Only the separate launcher invokes `main`.
A worker application's `start.mjs` creates a dedicated worker, which loads
`worker.mjs` and the application graph there. Starting inside a worker uses
that worker directly. Library builds have no launcher.

JavaScript calls a module namespace's `then` function during dynamic import.
Selecting that public name gives `JS_NAME` before any files are published.
A Tsonic function can still be named `then`. Give it a different public
name, for example `export { then as later } from "./actions.js";`, and
select `--export later`. Internal links use a private spelling when needed.

### Inspect a fault

Catch an arithmetic or bounds failure as a `RangeError`. Lock reentry uses
`Error`. Both carry a `category`, the checked `operation`, a `packageInstance`,
a `source` module path and the half-open UTF-16 offsets `start` and `end`.
For example, integer division and remainder by zero both report
`ZeroDivisor`. Inspect `operation` for `Divide` or `Remainder`. The offsets
identify the original expression even if several callers use one helper.

### Exercise the output

Run `npm test` after installing the sibling host and this package. The
[execution cases](test/) drive the CLI from fresh project directories and
start new Node processes for static import, dynamic import and launch.
The [recorder application](test/f03/main.ts) reads two four-sample blocks,
reports `observe(42, 1, 5, 8)` and closes once. The [integration checks](test/f03.test.mjs)
also inject an error after the observation and verify which error reaches
the caller after cleanup. Scratch output stays in `TMPDIR` or local `.temp`.

### Examples

| Example | Emitted operation |
| --- | --- |
| Audio | Forward four functions from three modules and publish `block128` as `renderBlock`. |
| Pixel | Update a caller's field through a mutable scalar parameter. |
| Mix | Add stereo samples through a mutable parameter or replace a shared mix while preserving snapshots. |
| Levels | Return the selected one of two writable fields. |
| Points | Copy a generic pair and shift its two independent points. |
| Ramp | Specialize a loop for 128 binary32 samples and read by bounded index. |
| Geometry | Select the supplied implementation of an interface method. |
| Transform | Pass a borrowed closure and return a moved capture. |
| Measurement | Distinguish integer and floating-point alternatives and update the integer payload. |
| Session | Prepare an owner for a call whose next argument can fail. |
| Column | Retain a checked array location in a mutable view field. |
| Meter | Retain, upgrade and close handles to a shared atomic scalar. |
| Series | Produce a lazy sequence and await a task. |
| Reservation | Release a pending owner when a finalizer replaces a return. |
| Reader | Move a shared owner into a closure and release it with the closure. |
| Selector | Pass and return a writable location through a callable. |
| Readings | Share an optional sensor reading and distinguish raw counts from calibrated temperatures. |
| Account | Transfer a locked account between dedicated Node workers. |
| App | Import the pixel constructor and function from the second module. |

Keep tasks, sequences and ordinary Node handles on their creating agent.
Use the [worker profile](#worker-ownership) for transferable shared owners.
Keep handles opaque. For Meter, call `close` once per strong handle created by `meter` or
`retain`. Scalar access uses native atomics. For Mix, pass a cell
holding a stereo record with `left` and `right` fields to `mix`. For shared
mixes, initialize the cell with `silence()`. Each `addTrack` replaces that
handle. Keep a prior mix with `snapshot`, read it with `samples`, and call
`close` once per snapshot and once for the final handle.

For Series, advance a sequence with `next()` and close an unfinished sequence with `return()`. A task runs
its synchronous prefix at creation. Register one `take(callback)` to receive
a microtask with `{ ok, value }`. A failed outcome carries the error in
`value`. Calling `close()` before delivery cancels outstanding work and
releases any undelivered result.

## Calling exports

The driver writes a `manifest.json` alongside each project's ESM modules.
It identifies the profile, launcher and library entry conventions.

| Parameter | How the caller supplies it |
| --- | --- |
| Direct | Pass the value in one argument. |
| Cell | Pass a stable single-element array. The callee can replace element zero. |
| Location | Pass two consecutive arguments, the owning storage and a field name or element index. |

A direct result is the returned JavaScript value. For a location result,
supply one additional final array argument. The function returns the base
storage and writes the selector to element zero of that array. Preserve the
location for the lifetime of the returned loan. For example, `amplify`
accepts a cell holding a channel followed by the gain, while `tick` accepts
a pixel directly.

Every callable is a JavaScript function. Call it directly with its arguments.
A closure that owns cleanup work has its own `release` method. The owner
calls `fn.release()` once after the final invocation. A borrowed recipient
never takes over this responsibility. The same convention applies to
functions passed in by a provider or library caller. Reserve the own
property `release` for that cleanup operation.

## Worker ownership

**Only post documented worker handles.** An interface value cannot be
transferred. Its method table and cleanup live on the prototype. Node can
silently copy only the payload. For example, `structuredClone` on both
suppliers in the [dispatch case](test/dispatch.test.mjs) produced
`{ value: {} }` with neither the method nor the drop hook. A successful
clone alone tells you nothing about whether a value can be transferred.

For cross-worker ownership, compile a library with `--worker` and load **the
same build** on each participating Node worker. Pass the handles supplied
by that build through structured clone. A successful post of an owner moves
one existing strong reference. Stop using that owner on the sending side.
To keep an owner there, call the emitted retain operation before posting.
A synchronous `DataCloneError` leaves the sender responsible for release.
If the receiver dies before releasing, its owner leaks. Arrange acknowledgement,
join and release explicitly. A borrowed handle requires a live owner through
the join.

| Payload | Worker behavior |
| --- | --- |
| Numeric, boolean, string, absence and finite index values | The read-only value may be replicated. |
| Atomic and supported worker mutex storage | Every recipient observes the same backing memory. |
| Value records, fixed arrays, closed unions and nested strong or weak handles | All stored components must support transfer. Drop hooks run once on the agent that releases the last owner. |
| Identity objects, borrowed fields, callable environments, interface values and deferred frames | The enclosing handle stays usable locally. Node rejects a clone of the handle, even inside another object. |

Each transferable handle family has one shared 64-bit strong count. Copy
increments it. The last release sets it to zero before beginning cleanup.
Weak upgrade uses compare-exchange while the count is positive. It returns
an owner or absence and never reopens a closed family. Weak handles have
no release duty. Thread capability and provider affinity requirements still
apply. A transfer involving a thread-bound provider requires its own approved
contract. Ordinary Node output keeps its local count.

The [ownership tests](test/shared.test.mjs) coordinate two workers at the
last release, exercise both legal orders and try an upgrade inside the
cleanup interval. The [lock tests](test/worker-locks.test.mjs) require an
actual waiter and check the next acquisition after a failure.

## Worker mutexes

Select `--worker` or the third argument of `projectOptions(bindings, selections, true, entries)`
for a dedicated worker. In this profile an application launcher starts its
own worker. For libraries, call functions that acquire locks from a worker.
Pass the same mutex to the workers by structured clone. Its owner word and
payload share a single buffer. Hold the owning handle until all users join.

On successful acquisition the worker owns the payload until guard cleanup
packs it back into shared storage and wakes a waiter. A reentrant acquisition
on that thread fails before waiting. A main-thread acquire fails. The
provider supports fixed numeric and boolean storage, finite indices, fixed
arrays, finite records and closed unions of those components, including
absence. Each union stores a tag and room for its largest payload. The
guard reads and writes only the active alternative. Source uses requiring
other layouts receive a target diagnostic.

## Embedding

Import all handles and operations from this package. A checked program
belongs to the compiler that created it.

```js
import * as js from "@tsonic/javascript";

const key = js.moduleKey("demo", "example.ts");
const text = "export function answer(): int32 { return 42; }";
const file = js.source(key, "example.ts", new TextEncoder().encode(text), null);
const caps = js.projectLimits(8,65536,10000,20,256,1000000,256,10000,64,1000000);
const result = js.checkSource(js.library([key], [file], [], caps, true));
if (js.outcomeKind(result) !== "Accepted") throw Error(js.outcomeKind(result));
const program = js.checkedProgram(result);
const select = js.compilerSelection(program, 0, "answer");
const output = js.emitJavaScript(program, js.projectOptions([], [select], false, []));
if (output.diagnostic) throw Error(output.diagnostic.message);
console.log(output.project.exports[0].name);
```

This prints `answer`. For an application use `application(key, ...)` and
empty selection and entry lists. For a library the second argument of
`compilerSelection` is the library root index. Select an exported name or
re-export. When several concrete entries share a name, obtain a concrete
reference with `publicEntry(program, index, rootIndex)` and use the final
entry list in `projectOptions(bindings, selections, worker, entries)`.
Type-only exports have no callable entry.

Use `externalSite(program, index)` to match a declaration to its module
and UTF-16 offset. Supply the revision, specifier, symbol, loading evidence,
inert flag, worker profile and location convention through `projectProvider`.
See [the type contract](compiler/target.d.ts) and [manifest reader](cli/manifests.js).
The provider receives mutable arguments as base and selector. Mutable
results use the trailing output convention above. Ownership and failure
contracts remain in force on exceptions. The compiler uses supplied
evidence for the dependency closure. It never executes user providers
during emission.

A successful emission supplies the files, selected exports, required
bindings and optional launcher through `result.project`. A target refusal
supplies `result.diagnostic`. Source checking and file publication are
separate from the pure target API.

The [foreign client](test/foreign.test.mjs) checks a native signed 32-bit
absolute value through Node-API, including the guarded minimum. This test
requires a C11 compiler named `cc` and the Node development headers under
the active Node installation prefix. The fixture checks the width of C
`int` before building. Its provider counts calls so the test can verify that
the invalid minimum never enters the operation. The client also checks
mutable locations, failure identity, immediate and retained callbacks,
explicit initialization and dependencies that do work during import.
Conformance runs only load the reviewed test providers. Silent output
alone cannot establish the absence of other effects.

## External declarations on the command line

Use `--contracts contracts.json --providers providers.json` before `--out`.
Include each declaration source in the normal input list. Paths are relative
to the project directory. Both files are UTF-8 JSON. The driver checks
source before reading providers. It never imports a provider.

The contracts file has a `modules` list. Each item supplies the `source`
path, a `revision`, the exact declaration `text` including its line endings,
and an ordered `operations` list. The frontend checks this text against
the input file. An operation has these fields.

| Field | Accepted values |
| --- | --- |
| `start` | Zero-based UTF-16 offset of the declaration, including its export keyword |
| `failure` | `Never` or `MayFail` |
| `affinity` | `Independent` or `CallingThread` |
| `reentrant` | Boolean |
| `obligation` | Text or null |
| `parameters` | One record per input, in signature order |

Each parameter supplies `normalWrite` and `failureWrite` (each `None`,
`Contents` or `Replace`), boolean `retained`, `callback` (`Never`,
`DuringCall` or `Retained`), `condition` (`None`, `ExcludeSignedMinimum`
or `Residual`) and `obligation` (text or null).

The providers file has a `bindings` list. Identify each declaration by
`source`, `start` and contract `revision`. Supply its ESM `specifier`,
exported `symbol`, `convention` (`Values` or `Locations`) and `evidence`.
Relative ESM specifiers resolve from the generated module. Evidence must
identify the `artifact`, `dependencyClosure` and `importOnlyRun` with
nonempty strings, specify the `profile` (`Node` or `NodeWorker`) and
affirm `inert` as true. These are provider guarantees backed by a separate
conformance run. The compiler checks the supplied metadata and includes
the required bindings in the output manifest.

## Rebuild the JavaScript compiler

Build the two sibling packages first as described above. From the target
repository, choose fresh output directories and run the following commands.

```sh
mkdir -p .temp
node ../tsonic/scripts/frontend-project.mjs .temp/input
node scripts/verify-platform.mjs .temp/input .temp/runtime
node scripts/build-frontend.mjs .temp/input .temp/runtime .temp/initial --target
diff -qr dist/compiler .temp/initial
node scripts/check-frontend.mjs .temp/input .temp/initial --target .temp/first
diff -qr .temp/initial .temp/first
node scripts/check-frontend.mjs .temp/input .temp/first --target .temp/second
diff -qr .temp/first .temp/second
```

The frontend supplies portable source, library roots, external
declarations and the typed input bridge. The target adds the emission
operations. Each generation verifies its own providers in a fresh Node
process and checks their digests, exported symbols and physical arities.
Silence on import alone cannot prove inertness. Each successor is built
with the preceding emitted compiler.

Use `node scripts/check-frontend.mjs .temp/input dist/compiler` to check
the frontend and its input bridge. Adding `--target` without a destination
checks the combined compiler without emitting files.

### Clean rebuild

Take the following files from the built JavaScript source checkout into a
fresh directory alongside the exported `input/src`, `input/project.json`, `input/input.ts`
and the complete `.temp/first` output renamed to `emitted`.

- All portable `src/*.ts` files in the checkout
- `scripts/check-frontend.mjs`, `scripts/load-compiler.mjs`,
  `scripts/compiler-project.mjs`, `scripts/generate.mjs`,
  `scripts/target-sources.mjs` and `scripts/platform-files.mjs`
- `runtime/node.json`, `dist/publish.js` and a `package.json` containing
  `{"type":"module","private":true}`

The sole file from `dist` writes files and manifests using Node's filesystem
API. The emitted compiler reads source as data. No package installation,
TypeScript compiler, or seed compiler is needed in this directory.

```sh
node scripts/check-frontend.mjs input emitted --target rebuilt
diff -qr emitted rebuilt
node scripts/check-frontend.mjs input rebuilt --target repeated
diff -qr rebuilt repeated
```

### Current self-hosted build

The current pair checks 236 modules with 7,383 declarations and 4,066
entries. It emits 211 ESM modules with 102 required bindings. The
manifest and provider library bring the total to 227 files. All 227
match in `.temp/initial`, `.temp/first` and each later rebuild. The
manifest SHA-256 is
`12f3e26d0c82025f9ce25893beaa6224c9a1d2dc3245baba5eb2968042622b83`.

The npm compiler already applies the [constant sharing rule](src/constants.ts).
`dist/compiler` now matches `.temp/initial` and every later rebuild.
At the switch to the npm bootstrap, before the new syntax checks, 122
modules shared 2,127 private constants across 3,420 arguments. Expanding
them reproduced the compiler shipped inside 0.2.0 byte for byte. The
manifest and provider files stayed unchanged.

The source build passed 918 frontend and 117 JavaScript checks.
The [recovery guide](https://github.com/tsoniclang/tsonic/blob/main/docs/guide/rebuild.md#recover-the-archive)
uses the [release metadata](docs/recovery/0.2.0) to recreate the tarball.
The earlier cutover repeated 751 checks against an installed host. The
[replay](test/replay/README.md) covers 99 emissions, 31 refusals and
126 executions. It includes one additional program that mutates a
returned object and repeats the comparison. The frozen projects below
still match exactly. See the [compiler source walkthrough](https://github.com/tsoniclang/tsonic/blob/main/docs/guide/compiler-source.md)
for compile-time bounds and private reader results.

### Earlier verification on 2026-12-22

The same production rebuild ran on Linux x64 with Node v26.13.1 before
and after separating the compiler modules. Each run used fresh local packages.

| Frontend / target | Checked modules | Declarations | Entries | ESM modules | Files compared |
| --- | ---: | ---: | ---: | ---: | ---: |
| `3eb015979` / `da58915` | 191 | 7,175 | 3,963 | 166 | 182 |
| [`dc10c8428`](https://github.com/tsoniclang/tsonic/commit/dc10c842834039a79bd53f4b30dcaf963fc54c8b) / [`8168f7c`](https://github.com/tsoniclang/tsonic-javascript/commit/8168f7c06ec5cd5e78a6aad2b4766135f35d5f77) | 233 | 7,217 | 4,001 | 208 | 224 |

The runtime exposed 102 verified functions, of which 101 were needed.
Within each row, all files including the manifest and providers matched byte for
byte across the seed output, first self-build and two clean rebuilds.
The clean runs used an empty command search path with global module search
and TypeScript stripping disabled. Use the same Node version, OS and
architecture to reproduce the provider witness in the manifest.

### Frozen comparison for ordinary projects

On 22 December 2026 [frontend `6d8543d72`](https://github.com/tsoniclang/tsonic/tree/6d8543d7278b5901400040101dc6cdf2eec25a52) and
[target `ef5b8df`](https://github.com/tsoniclang/tsonic-javascript/tree/ef5b8df65345deaf6440e1c672035b8addc502e4) passed both strict builds, 908 frontend checks
and 115 JavaScript checks. A consumer installed the host archive and
repeated 749 of the frontend checks. [Replay these programs](test/replay/README.md)
to compare a new compiler with the seed.

Each generation accepted 235 modules, 7,290 declarations and 4,047 entries.
All 226 files matched through three rebuilds, including 210 ESM modules,
the manifest and providers for 102 bindings. Replacing the result of
`fits` with `return width;` gave `BODY02` at `model/range.ts:4:12` with
both compilers. The Linux x64 manifest SHA-256 was
`06dcdce72f66f0793f79121738b759bdbe43981934b7a51c131d2ee6304eaeee`.

| Observation | Seed | Rebuilt |
| --- | ---: | ---: |
| Source summaries excluding budget refusals | 3,003 | 3,003 |
| Accepted / rejected / invalid within those summaries | 1,278 / 1,706 / 19 | 1,278 / 1,706 / 19 |
| Budget refusals across ten dimensions | 18,091 | 18,091 |
| JS projects emitted / refused | 98 / 31 | 98 / 31 |
| Runtime observations | 125 | 125 |

The seed and rebuilt compiler agreed on all ordered summaries and every
emitted file. Fresh processes checked behavior, release traces, failure
sites, launch profiles and worker coordination. See the [measurements](test/cost/README.md)
for all fourteen operations. The rebuilt compiler checked and emitted in
4.39 s at the median against 4.54 s for the seed. The separate check
allocated 4.10 GB against 1.36 GB.

### Limits of this result

- The full suites and rebuilds used Linux x64 and Node 26.13.1. Packed installs on Linux x64 checked the API, compiled the pixel and ran the output under Node 22.18.0, 22.24.0, 24.24.0 and 26.13.1.
- [Worker ownership](#worker-ownership) requires the same build on both agents and a transferable payload throughout. Worker mutexes require a [supported fixed layout](#worker-mutexes). A receiver that dies before releasing a transferred owner leaks that owner.
- The cutover adds independent Tsonic readers. Standalone and linked traversal match the historical F01 observation. Internal storage tests run against separate test roots, and malformed JavaScript inputs exercise the installed package.
- A generic `Pair` forwarding ambiguous input lifetimes needs explicit origins for each field. A returned callable or interface may retain its input. Use an owned flag such as `owned<boolean>` when a factory must be independent.
- Advance and close a sequence from the JavaScript host. Source can catch and propagate an opaque `Error`. Read failure details in the host. Fixed arrays support construction, move and indexed access. Explicit and implicit array copying are refused.
- The historical compiler remains the independent comparison and recovery source. Dynamic `dyn` dispatch and native targets are outside this result.
