# Compare two generations of the compiler

Use the sibling checkouts with both packages built. Run these commands
from the JavaScript checkout with Node 26. The tests also use a C compiler
and Node headers for the foreign call fixture. Start with a fresh directory.
Each replay executes the recorded programs, including native clients.
Only use cases produced locally from reviewed tests.

## Record the cases once

The frontend preloader observes public calls from typed clients. It records
the project roots, input bytes, mappings, external operations, budgets and
prelude flag. The tests still check the original result. Host tests for invalid
JavaScript object shapes run separately. The limit client normally runs as
a child process, so start it once with the preloader too.

```sh
mkdir -p .temp
work=$(mktemp -d "$PWD/.temp/replay.XXXXXXXX")
mkdir "$work/targets" "$work/sources"
(
  cd ../tsonic
  node test/reader/build.mjs --public
  export TSONIC_SOURCE_CASES="$work/sources"
  node --import ./test/contracts/record-projects.mjs --test \
    'test/e2e/*.test.ts' 'test/contracts/*.test.mjs'
  node --import ./test/contracts/record-projects.mjs test/contracts/limit-client.mjs forward
)
node test/support/build.mjs
TSONIC_CASE_DIR="$work/targets" node --test 'test/*.test.mjs'
```

The target harness retains the original project, bindings, observed driver
diagnostics, emitted files and commands. It records worker startup and
application execution separately. Random directory names are local to one
recording. Reuse that directory for both generations.

## Compare checking and emission

Follow the [rebuild instructions](../../README.md#rebuild-the-javascript-compiler)
first. In this example `.temp/first` is a successor of the installed compiler.

```sh
node test/replay/run.mjs --package source "$work/sources" "$work/package-source"
node test/replay/run.mjs --package target "$work/targets" "$work/package-target"
node test/replay/platform.mjs --package .temp/input .temp/runtime "$work/package-platform"
node test/replay/run.mjs .temp/first source "$work/sources" "$work/next-source"
node test/replay/run.mjs .temp/first target "$work/targets" "$work/next-target"
node test/replay/platform.mjs .temp/first .temp/input .temp/first "$work/next-platform"
diff -qr "$work/package-source" "$work/next-source"
cmp "$work/package-target/targets.jsonl" "$work/next-target/targets.jsonl"
diff -qr "$work/package-platform" "$work/next-platform"
```

Each source record contains an input digest and the public outcome.
Accepted projects include the module and declaration counts and ordered
entry names and result kinds. Other records preserve diagnostic details,
input failures or the first budget refusal. Full typed traversal runs in
the [public frontend client](https://github.com/tsoniclang/tsonic/tree/6d8543d7278b5901400040101dc6cdf2eec25a52/test/contracts).
The summaries alone cannot establish the correctness of every checked use.

Every successful target case compares its entire output to the original
driver output before executing fresh processes. The harness also checks
exit status, stdout, stderr and the recorder's function counts. Compare
the summaries between runs. V8 coverage files include process IDs and
timestamps and are consumed by the harness.

For a [clean rebuild](../../README.md#clean-rebuild), copy only
`run.mjs`, `projects.mjs`, `source.mjs`, `targets.mjs` and `platform.mjs`
into `test/replay` in the clean tree. Repeat the
three emitted commands with the clean compiler and input paths, the same
absolute case directories and fresh destinations. The platform client
exercises vector and list growth, cursor rollback, a supplementary
character, zero versus failure and the four boundary calls to `fits`.
