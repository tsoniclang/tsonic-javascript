# Reading npm packages

How the target js answers `find` and `describe` of the frontend ([part 14 of its design](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/14-descriptions.md)). The reader takes the types from the `.d.ts` files with the compiler of TypeScript. It never loads or runs the package.

## Files

| File | Owns | Excludes |
| --- | --- | --- |
| libraries/find.mjs | from a name and a folder to the installed package: folder, version, content, file with the types | types |
| libraries/program.mjs | the TypeScript program for the packages that are asked for, and their exports | Tsonic text |
| libraries/forms.mjs | the form of one type: text, conversion, values, or the reason why there is none | which signature is taken |
| libraries/signatures.mjs | the forms of a function with several signatures | text of a module |
| libraries/describe.mjs | the answer: declarations, facts, links, omissions | the rules of the checker |

`libraries` imports nothing from `src`, and `src` nothing from it.

## Finding

1. A name that Node itself has (`fs`, `node:fs`) is Node's module. Its types come from `@types/node` in the project. If that is missing, the answer says so and names the package.
2. Any other name is looked up as Node does for an `import`, from the folder of the package that asks.
3. The identity is the real folder, the version, and a digest of `package.json` and of the files with types that are read.

## Forms

| TypeScript | Tsonic | On the way |
| --- | --- | --- |
| `number` | `float64` | |
| `string`, `boolean`, `void` | the same | a text with half a surrogate pair is refused |
| `"a" \| "b"`, `1 \| 2`, `true` | `string`, `float64`, `boolean` with `values` | |
| `T \| null \| undefined` | `T \| null` | |
| `any`, `unknown` | `Unknown` | |
| class, interface with methods | a handle | |
| interface that has only fields, such as options | a class with these fields. The constructor takes the required ones. A field that can be left out is `T \| null`. | copied. A field that is `null` is not passed. |
| `string[]`, `number[]`, `boolean[]` as a result | a list | copied once, because the package can keep and change its own |
| union as an input | one form for each part that has one | |
| function, generic signature, promise, intersection, object type without a name | not yet | |

## Several signatures

TypeScript takes the first signature that accepts the arguments. For each signature in its order, each number of inputs and each choice of parts of the unions there is one candidate:

1. An earlier signature that accepts the same inputs is the one that TypeScript takes. Then this candidate is never called and is dropped. Values of a fixed list are tested one by one, and only those that are left stay.
2. Two candidates with the same inputs in Tsonic: the first one stays, with its values.
3. If an earlier signature would accept some of the inputs and it cannot be said which, the candidate is left out with this reason.
