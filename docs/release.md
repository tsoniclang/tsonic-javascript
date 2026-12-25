# Publishing on npm

## Release notes for 0.3.0

Version 0.3.0 supports only Node 26, starting with 26.13.1. Node 22 and 24 are no longer supported.

The compiler `@tsonic/javascript` and the optional launcher `tsonic` are
version 0.3.0. The launcher forwards `tsonic js` to `tsonic-js`.
The [installation guide](https://github.com/tsoniclang/tsonic/blob/main/docs/handbook/start/install.md)
covers the command changes since 0.2.0.

The compiler uses `@tsonic/node-js` 0.1.0 for imports starting with
`node:`. Install `@tsonic/globals-js` 0.1.0 for `js:globals` and `js:intl`.
Typed JSON parsing and writing are in `@tsonic/json` 0.1.0.
The site generator `tsumo` 0.1.0 uses the same compiler and libraries.

## Packages

Five packages belong to this release. Dependencies come before the packages that need them. The launcher is optional.

| Package | Repository | Needs |
| --- | --- | --- |
| `@tsonic/node-js` | `node-js` | `@types/node` |
| `@tsonic/globals-js` | `globals-js` | |
| `@tsonic/json` | `libs/json` | |
| `@tsonic/javascript` | this one, with the frontend from `tsonic` | `@tsonic/node-js`, `typescript` |
| `tsonic`, optional | the folder `launcher` of `tsonic` | |

The `tsonic` launcher forwards `tsonic js build` to `tsonic-js build`. Nothing refers to it, so it can be published at any time after `@tsonic/javascript`, or not at all. On npm the name has the version 0.0.84, which contains something else. Once 0.3.0 is there, `npm install tsonic` gives the new package.

## 1. Versions

The version of each package is in its `package.json`. When a package changes, update its version and every dependency that names it. Include the dependencies and development dependencies of the private test project `tsumo`. After a change here, `npm install --package-lock-only --ignore-scripts` writes the lock file.

During development `node-js` is the folder beside this one. `package.json` has the version, as npm gets it, and `package-lock.json` has the place: `node_modules/@tsonic/node-js` is a link to `../node-js`. `npm ci` makes this link if the version of the folder is the one in `package.json`. The lock file is not in the archive.

## 2. Build and test

Put `tsonic`, `tsonic-js`, `node-js`, `globals-js`, `libs` and `tsumo` beside each other, each at the commit of the release. Linux x64 and Node 26.13.1 are needed for the build. The supported Node versions are listed in the release notes above.

```sh
cd tsonic
npm ci --ignore-scripts
npm test
cd ../node-js
npm ci --ignore-scripts
cd ../tsonic-js
npm ci --ignore-scripts
npm test
```

The first command that builds downloads the published compiler that `tsonic` starts from, and keeps it in `tsonic/.temp/bootstrap`.

Test all three libraries with the command built here.

```sh
export TSONIC_JS="$PWD/dist/start.mjs"
cd ../node-js && npm test
cd ../globals-js && npm test
cd ../libs/json && npm test
cd ../../tsonic-js
```

## 3. Archives

```sh
node scripts/release.mjs ../archives
```

This writes the five archives into the new folder `../archives` and checks them. It publishes nothing. The folder is its only argument. It ends with an error if

- a repository has a change without a commit;
- `dist` was not built from the files that are there. `dist/build.json` has a hash of everything that the build reads: the sources and scripts of this repository, those of the frontend in `tsonic` with its licence, and the sources of `node-js`. `npm pack` checks this too;
- `@tsonic/host` and `@tsonic/node-js` in `node_modules` are not the folders `tsonic` and `node-js` whose commits the script prints;
- an archive has no licence or no README, or a file that is not needed to use the package;
- the `package.json` in an archive is private, names a package in `dependencies` without an exact version, or has `optionalDependencies` or `peerDependencies`. What only the development needs is not part of this: `@tsonic/host` is `file:../tsonic` in the `devDependencies`, which npm does not install for a user;
- the archives do not work together. The script serves them as a registry for npm on this computer, and installs them by their names in an empty folder outside of the repositories. So each package gets the others by the versions that stand in it. There the command makes, checks and builds a program with `node:fs`, `js:globals` and `@tsonic/json` that reads and writes an integer above the exact range of JavaScript numbers, `tsonic js` starts the same command, the program runs, the programming interface is loaded, and a second program uses a library that is made there. Two programs check errors: `check` names the file and the line, and so does the stack of an error of the running program.

Tsumo tests the release as a consumer. Its `package.json` must set `"private": true`. The script checks its clean commit, extracts that commit into the temporary work folder, installs the compiler and libraries from the local registry and runs `npm run build`. The resulting `out/js/start.mjs` creates and builds a small site. The check reads the home page and the rendered post. Both the program and site stay in the temporary folder. Only the five packages in the table go through `npm pack` and appear in the publish commands.

Packages of others, such as `typescript`, come from the registry that npm is set to. At the end the script prints the sizes and the commands for the next step.

`tsumo` needs versions that npm does not have yet, so `npm install` cannot work there before the release. Its tests run with the archives:

```sh
cd ../tsumo
npm install --no-save --no-package-lock --ignore-scripts ../archives/tsonic-node-js-0.1.0.tgz ../archives/tsonic-globals-js-0.1.0.tgz ../archives/tsonic-javascript-0.3.0.tgz
npm test
cd ../tsonic-js
```

## 4. Publish

```sh
npm login
npm publish ../archives/tsonic-node-js-0.1.0.tgz
npm publish ../archives/tsonic-globals-js-0.1.0.tgz
npm publish ../archives/tsonic-json-0.1.0.tgz
npm publish ../archives/tsonic-javascript-0.3.0.tgz
npm publish ../archives/tsumo-0.1.0.tgz
npm publish ../archives/tsonic-0.3.0.tgz        # optional
```

These are the files that were checked. Nothing is built again. npm asks for a one-time code for each one if the account uses it. The packages of `@tsonic` are public, because `publishConfig` says so.

If one of them fails, the others before it can stay: nothing refers to a later one. A version that was published cannot be replaced. A correction gets the next version, also in the packages that name it.

## 5. After it

In an empty folder:

```sh
npm install --save-dev @tsonic/javascript
npx tsonic-js new
npx tsonic-js build
```

### In the first days

A user can tell npm to take only versions of a certain age, for example with `min-release-age=7` in `~/.npmrc`. npm does not set this itself. Such a user sees one of these results until our versions have that age:

| Command | Result |
| --- | --- |
| `npm install @tsonic/javascript`, and no version is old enough | `ENOVERSIONS`: `No versions available for @tsonic/javascript` |
| the same, and 0.2.0 is old enough | npm installs 0.2.0 and says nothing |
| `npm install @tsonic/javascript@0.3.0` | `ETARGET`: `No matching version found for @tsonic/javascript@0.3.0 with a date before …` |
| `npm install tsonic` | npm installs 0.0.84, which is something else, and says nothing |

The user can wait, or make an exception for our packages:

```sh
npm install --save-dev '--min-release-age-exclude=@tsonic/*' @tsonic/javascript
```

The pattern has to be `@tsonic/*`, because `@tsonic/javascript` needs `@tsonic/node-js` of the same day. For `tsumo` and `tsonic` it is one more `--min-release-age-exclude` with that name. `npx tsonic-js --version` shows which version was installed.

The first build of `tsonic` starts from a published compiler, which [its guide](https://github.com/tsoniclang/tsonic/blob/main/docs/guide/rebuild.md#starting-compiler) names. A new release does not change that.
