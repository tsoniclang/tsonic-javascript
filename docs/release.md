# Publishing on npm

Five packages belong to a release. They are published in this order, because a package names exact versions of others before it. The last one is optional.

| Package | Repository | Needs |
| --- | --- | --- |
| `@tsonic/node-js` | `node-js` | `@types/node` |
| `@tsonic/globals-js` | `globals-js` | |
| `@tsonic/javascript` | this one, with the frontend from `tsonic` | `@tsonic/node-js`, `typescript` |
| `tsumo` | `tsumo` | `@tsonic/node-js`, `@tsonic/globals-js` |
| `tsonic`, optional | the folder `launcher` of `tsonic` | |

`tsumo` is built by the `@tsonic/javascript` of the same release. `tsonic` starts the command of a target: `tsonic js build` is `tsonic-js build`. Nothing refers to it, so it can be published at any time after `@tsonic/javascript`, or not at all. On npm the name has the version 0.0.84, which contains something else. Once 0.3.0 is there, `npm install tsonic` gives the new package.

## 1. Versions

The version of each package is in its `package.json`. A package that has changed gets a new one, and so do the lines in the other packages that name it: `dependencies` here and in `tsumo`, and `devDependencies` in `tsumo`. After a change here, `npm install --package-lock-only --ignore-scripts` writes the lock file.

During development `node-js` is the folder beside this one. `package.json` has the version, as npm gets it, and `package-lock.json` has the place: `node_modules/@tsonic/node-js` is a link to `../node-js`. `npm ci` makes this link if the version of the folder is the one in `package.json`. The lock file is not in the archive.

## 2. Build and test

Put `tsonic`, `tsonic-js`, `node-js`, `globals-js` and `tsumo` beside each other, each at the commit of the release. Linux x64 and Node 26.13.1 are needed.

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

The other three repositories have `npm test` too. Their README says how.

## 3. Archives

```sh
node scripts/release.mjs ../archives
```

This writes the five archives into the new folder `../archives` and checks them. It publishes nothing. It ends with an error if

- a repository has a change without a commit;
- `dist` was not built from the files that are there. `dist/build.json` has a hash of everything that the build reads: the sources and scripts of this repository, those of the frontend in `tsonic` with its licence, and the sources of `node-js`. `npm pack` checks this too;
- `@tsonic/host` and `@tsonic/node-js` in `node_modules` are not the folders `tsonic` and `node-js` whose commits the script prints;
- an archive has no licence or no README, or a file that is not needed to use the package;
- the `package.json` in an archive is private, names a package in `dependencies` without an exact version, or has `optionalDependencies` or `peerDependencies`. What only the development needs is not part of this: `@tsonic/host` is `file:../tsonic` in the `devDependencies`, which npm does not install for a user;
- the archives do not work together. The script serves them as a registry for npm on this computer, and installs them by their names in an empty folder outside of the repositories. So each package gets the others by the versions that stand in it. There the command makes, checks and builds a program with `node:fs` and `js:globals`, `tsonic js` starts the same command, the program runs, the programming interface is loaded, and `tsumo` makes a small site.

Packages of others, such as `typescript`, come from the registry that npm is set to. At the end the script prints the sizes and the commands for the next step.

## 4. Publish

```sh
npm login
npm publish ../archives/tsonic-node-js-0.1.0.tgz
npm publish ../archives/tsonic-globals-js-0.1.0.tgz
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

npm does not find a new version as long as it is younger than `min-release-age` in the settings of the user.

The first build of `tsonic` starts from a published compiler, which [its guide](https://github.com/tsoniclang/tsonic/blob/main/docs/guide/rebuild.md#starting-compiler) names. A new release does not change that.
