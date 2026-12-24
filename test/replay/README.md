# Comparison with the released compiler

The corpus contains whole programs and what the compiler 0.2.0 does with each. [The design](../../docs/design/lld/08-tests.md#appendix-comparison-with-020) describes the format of a case, what is compared, and the intended differences.

Compare a compiler, given as the path of its command, with the record:

```sh
node test/replay/run.mjs compare dist/command/start.mjs
node test/replay/run.mjs compare dist/command/start.mjs suspension examples/example-mix
```

The command prints each difference and ends with status 1 if there is one that [intended.mjs](intended.mjs) does not list. The programs and their output stay in a folder below `.temp`, which the last line names.

## Add a case

Write a file `corpus/<group>/<name>.json` with `arguments`, `files` and `runs`. The arguments are those of 0.2.0, so they end with every source that the root imports. Then record it with 0.2.0:

```sh
mkdir -p .temp/released
npm pack @tsonic/javascript@0.2.0 --pack-destination .temp/released
tar -xzf .temp/released/tsonic-javascript-0.2.0.tgz -C .temp/released
node test/replay/run.mjs record .temp/released/package/dist/driver.js closing/a-new-case
node test/replay/run.mjs --exact compare .temp/released/package/dist/driver.js
```

The last command compares 0.2.0 with its own record. It must find nothing.
