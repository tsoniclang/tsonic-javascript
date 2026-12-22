# Rebuilding the compiler

Build `tsonic` and this repository first, as the [README](../README.md#build-and-test) says. From the target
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

## Without a checkout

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

The comparison works on Linux x64 with one version of Node. The [guide of the frontend](https://github.com/tsoniclang/tsonic/blob/main/docs/guide/rebuild.md#recover-the-archive) says how to recover the starting compiler.
