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
node dist/driver.js --out out/levels --library examples/levels.ts --export balance
node dist/driver.js --out out/points --library examples/points.ts --export shift
node dist/driver.js --out out/ramp --library examples/ramp.ts --export block128 --export sampleAt
node dist/driver.js --out out/geometry --library examples/geometry.ts --export areaOf
node dist/driver.js --out out/transform --library examples/transform.ts --export translate --export scale
node dist/driver.js --out out/measurement --library examples/measurement.ts --export percent
node dist/driver.js --out out/session --library examples/session.ts --export record
node dist/driver.js --out out/column --library examples/column.ts --export adjust
node dist/driver.js --out out/meter --library examples/meter.ts --export meter --export observe --export update --export read --export retain --export close
node dist/driver.js --out out/app --app examples/main.ts examples/tick.ts
```

Give each command a fresh output directory. Supply the root once, followed
by all other project sources under the current working directory. Repeat
`--export NAME` for additional library functions. The installed command is
`tsonic-js`.

The pixel library exposes `tick` from `module0.mjs`. It takes a mutable pixel with
an integer `red` field. The levels library writes through the channel selected by a
mutable return. The points example copies a generic pair before shifting
both points. The ramp library specializes a buffer loop for 128 binary32
samples and exposes bounded access. Geometry dispatches through a checked
interface. Transform passes and returns closures. Measurement distinguishes
integer and floating-point cases and passes a writable payload. Session
transfers an owner to a call whose later argument can fail. Column stores a
checked array location in a mutable field. Meter uses a single Node agent
for handle ownership and native atomics for scalar access. Call its `close`
export once per strong handle created by `meter` or `retain`. The application imports
its dependencies from
`module1.mjs`. Only `start.mjs` invokes the application entry.

## Embedding

Call `emitJavaScript(program, new NodeESM(entries, bindings))` with the
accepted checked program. For applications pass an empty entry list. For a
library select concrete public entry references from its root modules.
Supply foreign bindings by declaration with the checked contract revision,
the ESM import, and evidence covering inert loading of its dependency tree.
The file driver handles source-only projects.

A successful emission supplies the files, selected exports, required
bindings and optional launcher through `result.project`. A target refusal
supplies `result.diagnostic`. Source checking and file publication are
separate from the pure target API.

## Status

Initial emission covers direct source calls, constructors, field mutation,
selected numeric operations and structured statements. Support for the
complete checked language and executable acceptance is in progress. The
examples are ordinary compiler inputs. Runtime behavior remains unverified.
