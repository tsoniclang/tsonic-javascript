# Tsonic JavaScript target

This package turns an accepted Tsonic program into standalone Node ESM source.
It consumes the installed public API of `@tsonic/host`. Emitted modules have
no compiler dependency.

## Build and emit

Use Node 22.18 or newer. Build the sibling `../tsonic` package first.
The local development dependency installs a copy of its package contents.
Repeat `npm ci` after rebuilding the host.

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

Source diagnostics use one-based lines and columns. The driver includes
the spelling, expected and actual values and related locations when the
frontend supplies them. The default budget allows 200 diagnostics. Place
`--diagnostics COUNT` before `--out` to
change the budget. A limit refusal reports the operation and its cost.

## Generated projects

Each library publishes the selected functions from `module0.mjs`. Importing
the application modules does no application work. The separate `start.mjs`
launcher calls the selected main function.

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

Handle ownership and deferred work run on one Node agent. Keep handles
opaque. For Meter, call `close` once per strong handle created by `meter` or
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

## Worker mutexes

Select `--worker` or the third argument of `new NodeESM(entries, bindings, true)`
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

Call `emitJavaScript(program, new NodeESM(entries, bindings))` with the
accepted checked program. For applications pass an empty entry list. For a
library select concrete public entry references from its root modules.
For a named export or re-export, use
`new NodeESM([], bindings, false, [new JavaScriptSelection(root, name)])`.
The root is a checked library module. A name with multiple concrete entries
requires its chosen entry as the third argument to `JavaScriptSelection`.
Type-only exports cannot provide a callable entry.

Supply foreign bindings by declaration with the checked contract revision,
the ESM import, and evidence covering inert loading of its dependency tree.
Pass `NodeWorker` to the final argument of `LoadingEvidence` for a worker
binding. The default is `Node`. Mutable foreign operations
require explicit `"Locations"` as the last argument of `JavaScriptBinding`.
The provider receives each mutable argument as a base and selector and
returns mutable results using the trailing output convention above.
A foreign binding must respect the source ownership and failure contracts
even if it throws. Loading evidence is supplied by the provider and is never
inferred by executing its module during compilation.

A successful emission supplies the files, selected exports, required
bindings and optional launcher through `result.project`. A target refusal
supplies `result.diagnostic`. Source checking and file publication are
separate from the pure target API.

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

## Build the frontend compiler

Build the two sibling packages first. Run these commands from the JS
target repository with fresh output directories.

```sh
mkdir -p .temp
node ../tsonic/scripts/frontend-project.mjs .temp/frontend-input
node scripts/verify-platform.mjs .temp/frontend-input .temp/node-runtime
node scripts/build-frontend.mjs .temp/frontend-input .temp/node-runtime .temp/frontend
node scripts/check-frontend.mjs .temp/frontend-input .temp/frontend
```

The first command after directory creation exports the frontend's ordinary
library roots, source bytes, external declarations and Node primitives.
The verification command checks the pinned declaration and file digests
in `runtime/node.json` before importing the runtime alone in a fresh Node
process. The approved graph loads definitions, private identity storage
and character patterns. It performs no application IO, starts no threads
and installs no application callbacks. Review changes to the entire graph
and its effects before updating these digests. A silent import by itself
is insufficient.

The build checks the public program, matches every provider symbol and
physical parameter count, then emits `checkSource` and the compiler's
public input and result functions. It includes the verified platform
files with the output. The last command constructs the same project using
those emitted functions, with no import of either seed package. Compare
the reported module, declaration and entry counts with the first build.

For a combined source check, append `--target` to the last command. This
includes the actual emitter bodies and their platform declarations. It
reports file, line, column and diagnostic code for rejected sources.
This check currently diagnoses the remaining target migration work.

## Verification and limits

The emitted frontend has accepted its own source and the portable input
adapter. The JS emitter still requires the seed to build, so this covers
the frontend part of self-hosting. Example runtime behavior and full
language acceptance remain unverified. The compiler does not yet support
every worker storage shape or all combinations of owned closure captures.
Complex temporary cleanup still requires review.
