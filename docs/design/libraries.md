# Reading npm packages

How the target js answers `find` and `describe` of the frontend ([part 14 of its design](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/14-descriptions.md)). The reader takes the types from the `.d.ts` files with the compiler of TypeScript. It never loads or runs the package.

The command makes the inputs of `describe` and turns its answer into calls of the frontend and of the backend ([command.md](command.md), sections 4 to 6). What the frontend cannot take, such as plain data with a list in a field, it leaves out.

## 1. Files

| File | Owns | Excludes |
| --- | --- | --- |
| libraries/package.mjs | the package that a file belongs to, and the identity of an installed package. It needs no TypeScript, because the command uses it for Tsonic libraries too. | names of modules |
| libraries/find.mjs | from a name and a folder to the installed package: folder, version, file with the types, format of the file that Node loads; and whether Node finds a given file by a name | types |
| libraries/program.mjs | the TypeScript program for the packages that are asked for, their exports and how each one is reached | Tsonic text |
| libraries/homes.mjs | the module that a type belongs to, the names of types, ids | forms |
| libraries/types.mjs | what TypeScript knows of a type and has no function for: a type with other types for its parameters, and whether a value can fit it for some of them | forms |
| libraries/generics.mjs | what a type parameter stands for | forms |
| libraries/choices.mjs | the types that a class with type parameters is described for: which choices are the same one, the name of each, and the one of the bare name | forms |
| libraries/forms.mjs | the form of one type in each direction: text, conversion, values, or what is known about a type without a form | which signature is taken |
| libraries/origins.mjs | which inputs a result can come from, and which inputs are owned for that reason | facts |
| libraries/inputs.mjs | the places of the inputs of one signature, and whether it can be called with the object that the output calls with | forms |
| libraries/signatures.mjs | the calls of a function with several signatures | text of a module |
| libraries/describe.mjs | the answer: modules, declarations, facts, links, omissions | the rules of the checker |

`libraries` imports nothing from `src`, and `src` nothing from it. `command/reader.mjs` is the only file of the command that uses the reader. It loads it when a program has a name for npm, because loading TypeScript takes about 0.2 seconds.

## 2. Finding

1. A name that Node itself has (`fs`, `node:fs`) is Node's module. Its types come from `@types/node` in the project. If that is missing, the answer says so and names the package.
2. Any other name is looked up as Node does for an `import`, from the folder of the package that asks: once for the file with the types, and once for the file that Node loads. `exports` can name different types for `import` and `require`, and `typesVersions` other ones for a version of TypeScript. The source that asks is a module, so the types for `import` count. The second file is not run. Its format is that of its ending, else the `type` of its package, else whether it has the syntax of a module.
    If nothing is found, the answer says that no installed package provides the name, and which name a package has to declare for it: the part up to the first `:`, else the name of the package on npm. The text is the same for every name. The reader knows no library in Tsonic, also none of ours, because anybody can provide a name such as `js:globals` ([part 13 of the design of the language](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/13-modules.md), section 6). The handbook says which package to install.
3. **Identity:** the name, the version, and the place of the package relative to the folder of the application. So two copies of one version are two libraries, and the ids do not contain a path of the computer.
4. **The types of Node in a package.** A package can use `Buffer`, `NodeJS` or a module of Node in its types and not say so with a reference. The same holds for `URL`, `Response` and the other names that Node has in common with a browser. So the types of Node are always there: those of a used module of Node, else those that a package finds, else those of the project. If there are none, the reason for a type that was not found says so.
5. **Content:** a digest of `package.json` and of all files with types of this package that were read. `contentOf(origin)` computes it again from the disk, so that the command sees whether a package was changed after it was described.

## 3. The answer

`describe(folder, uses, members)` takes all uses of a program at once. `folder` is the folder of the application. A use is `{ library, names }`: what `find` returned for the name in the folder of the package that asks, and `names` of the row of `wantedModules`. `members` is the list of `spelledMembers`. It gives one row for each module, also for those that only a type refers to.

| Field | Contents |
| --- | --- |
| instance, module, native, content | for `describeModule` |
| origin | the folder of the package and the paths of the files that `content` covers, or `null` for the types of JavaScript itself, whose content is the version of TypeScript |
| libraries | the uses whose exports are in this module, as they came in. So the caller knows what a name of a program means. |
| items | the declarations in their order, each with its id, its name in the text, its name in the library (`Outer.Inner` for `Outer_Inner`), and its text. A function also has its inputs, each with its text, what kind of value it is, and its values if there is a list, and its open type parameters. A class has its members. |
| refers | names in this module for types of another one, for `referTo` |
| passes | exports that are declared in another module, for `passOn` |
| facts | one row for each fact: the name of the function of the interface, the id and the inputs, in the order of [part 11](https://github.com/tsoniclang/tsonic/tree/main/spec/current/lld) |
| absent | the names that a program imports and the package does not have. If the package has no types for the module, as `@types/node` for `node:sys`, each name is left out with that reason. |
| omitted | what was left out: its id, the id of its class or `null`, its name, what is known about its inputs, its reason. The inputs are `null` for something that is no function. |
| links | for the backend: one row for each function, and for each class of plain data and its constructor, with the id |

- **Home.** A type is declared in the module where the package declares it: the module `node:fs` for `Stats`, a file for a type of a package, `global` for a type without a module. `fs/promises` refers to the same `Stats`.
- **Names.** A type inside a namespace is `Outer_Inner`. A type without a name is called after its place: `readFileSync_options` for the input `options` of `readFileSync`, `f_result` for a result. A second one with the same name gets `_2`, in the order of the signatures. A program can import these names too, if something that it imports needs them: `import { readFileSync, readFileSync_options_2 } from "node:fs"`.
- **An export without a name.** Tsonic has no `import a from "…"`. So what a module exports with `export default` or `export =` gets the first of these names that no other export of the module has:
    1. the name of its declaration: `import { MarkdownIt } from "markdown-it"`, also for `export default function greet()` and `export { greet as default }`. A name with `_` in front is no such name: TypeScript writes `_default` for an expression, and packages use `_instance` for something that nobody imports.
    2. the last part of the name in the import, with `_` for each character that a name cannot have: `import { cool_words } from "@scope/cool-words"`.

    A name that only a type has is free for a value. So `export = Database`, a constructor beside the type `Database.Database` of its objects, gives one class `Database` with a constructor.

    If both are taken, it is left out. If a program imports the second name and the export has the first one, the finding says so: `its default export is called e here`. A type of a class without a name is `Default`.
- **A reserved word as a name.** A package can export `enum` or `delete`, and Tsonic can import them: `import * as z from "zod"` and `z.enum(…)`, or `import { enum as choice } from "zod"`. But no declaration can have such a name. So it is described as `_enum` and passed on as `enum`. An input with such a name gets the `_` too.
- **How an export is reached** is part of the link. There are two ways: `named`, an export of the module with its name, and `member`, a member of the default export. The default export of a module is its export with the name `default`, and Node gives a CommonJS module exactly one: the object `module.exports`. The format of the file that Node loads decides, not only that of the file with the types, because many packages have one file with types for both formats:

    | Types | File of Node | A name `a` | `export default` | `export =` |
    | --- | --- | --- | --- | --- |
    | CommonJS | CommonJS | member `a` | member `default` | named `default` |
    | module | CommonJS | member `a` | named `default` | |
    | both | module | named `a` | named `default` | named `default` |

    So `export =` is always the default export, for a function with properties, a class and an object. Its properties are members of the same object. The values of Node's modules are always read as members, because the import of a name only copies the value at the start.
- **A package that has only types** has nothing to load. Its types can be used, and its functions and values are left out with this reason.

## 4. Forms

| TypeScript | As an input | As a result |
| --- | --- | --- |
| `number`, `string`, `boolean` | `float64`, `string`, `boolean` | the same. A text with half of a surrogate pair is refused. |
| `"a" \| "b"`, `1 \| 2`, `true` | `string`, `float64`, `boolean` with a list of values | without the list |
| `T \| null`, `T \| undefined`, also for a type parameter | `T \| null` | `T \| null` |
| input that can be left out | one form without it and one with a value | |
| `void`, `never` | the result of a function of the program: `never` stays `never`, so a function that returns does not fit | `void`, `never` with the fact that the call does not end |
| `any`, `unknown` | `Unknown` | `Unknown` |
| `Uint8Array` and what extends it, such as `Buffer` | `Slice<uint8>`, if a plain `Uint8Array` is accepted | `uint8[]` |
| `T[]`, `readonly T[]` | `Slice<T>`. A slice cannot be `null` in Tsonic, so `null` is left out with its reason if no other part of the union can take it. | `T[]` |
| `ArrayLike<T>`, `Iterable<T>` | `Slice<T>`, and also `string` if a text fits, as for `Iterable<string>` | a handle |
| `"a" \| (string & {})`, `"a" \| Record<never, never>` | `string`. That is how packages write that other texts are possible. | `string` |
| `Promise<T>` | `owned<Task<T>>` | `Task<T>` |
| `T \| Promise<T>`, `void \| Promise<void>` | one signature for each part | `Task<T>`. The program waits for it, as `await` in JavaScript takes both. |
| `Error` | `Error` | `Error` |
| class, interface with methods | a handle | a handle |
| object that has only fields, also with an index signature for others | a class of the category `value` with the named fields | a handle with a function to read each field |
| `A & B` of objects | as one object with the members of both | the same |
| function with one signature | `owned<(x: string) => void>` | a function |
| union | one signature for each part | a union, if the parts can be told apart: text, number, truth value, bytes, list, function, one kind of object without a constructor signature. Bytes and a list of a type parameter cannot, because the parameter can be `uint8`. |
| type parameter without a bound, or with `{}` | the type parameter | the type parameter |
| type parameter of a function with another bound | the bound | the bound |
| type parameter of a class, if all parameters of the class have another bound | left out | the bound |
| a type that TypeScript computes, such as `T extends true ? A : B` or `T[K]`, if it depends on a type parameter of a class or on an open one | left out | the smallest type that TypeScript knows for all cases: `A \| B` |
| tuple, `bigint`, `symbol`, object with any keys, function with several signatures | left out | left out |

**Objects that have only fields.** As an input, the program makes them: a class with the name of the type, whose constructor takes the required fields. A field that can be left out is `T | null` and is only passed if it is not `null`. A field with exactly one possible value, such as `withFileTypes: true`, is not in the class and is always passed. **As a result** they are a handle, called `Name_Object`. **Reason:** the library can keep and change the object, it can contain itself, and copying a large tree to read one field is work that nobody asked for. If a program gets such an object, the inputs with the type `Name` accept it too.

**Objects as inputs.** An input accepts a handle only if the program can have one: a described function, field or callback gives it, or the program imports its type. **Reason:** `writeFileSync` also takes twelve kinds of typed arrays and a `URL`. Without this rule it had 45 signatures, and 42 of them could not be called. What is left out is listed with its reason, like every other omission. A new result can make a handle available and with it more results, so the description is repeated until no handle is added.

**Copies.** Lists and bytes are copied in both directions, because `.d.ts` files do not say whether a library keeps or changes them. What a library writes into bytes that it got as an input does not reach the program. The value classes are made new for each call. A handle, a text and a number are passed as they are.

**Functions as inputs.** They are `owned`, because a library can keep them. `owned` is around the whole type, so an input that can also be `null` is `owned<(() => void) | null>`. The contract says that they can be called during the call and later, often, and again before they have returned, on the same thread. The library can handle their errors. A list of functions and an object with a function in a field are `owned` too, and say the same about the functions in them. All inputs of the function are passed. If one of them has no form, it and those behind it are not passed. `...args` is one list. Where the library ignores the result (`void`, `any`, `unknown`), the result is `void`. A result with several parts, such as `boolean | void`, gives one signature for each part. In a field or a list there can only be one form, so there it is `boolean | null`.

**Functions as results** have only the inputs that are required. A function whose number of inputs is not known, or that needs an object as `this`, is left out.

**Classes.** Constructors, static methods, methods, fields and accessors. A field is read with a function without inputs, and written with one that takes the value if it is not `readonly`. `asBase()` gives the same object as its base class, and an object that is a promise and has members of its own, `Promise<T> & { … }`, as a `Task<T>`. A class whose name is not imported has no constructor in the description. `this` as a result is the class itself.

**Classes and interfaces with type parameters.** The program cannot choose the types of such a class. So it is described for the types that the package names, as a class of its own without type parameters: `Box<string>` is `Box_string`. TypeScript puts the types into the members, and their forms follow from that.

- **When.** If one of the type parameters has no bound. If all of them have one, as in `Moment<Valid extends boolean>`, there is one class for all choices, because every result fits the bounds. A result `List<Valid>` of such a class is a `List_boolean`, and its constructor makes the object for the bounds.
- **The bare name.** `import { Request }` and `new Store()` mean the choice where each type parameter is its default, else its bound, else `unknown`. This class has the name of the declaration, also where the package writes the same types out.
- **Other choices.** The name gets the short name of each type behind it, up to the last one that is not that of the bare name: `Store_string_float64` for `Store<string, number>`, `Answer_User` for `Answer<User>`, `Box_string_list` for `Box<string[]>`. A type without a name is `object`, `function`, `tuple` or `union`: `Request_object_Body` for `Request<{ id: string }, Body>`. If this part is longer than 60 characters, it is `other`. A name that is taken gets a number, as every other one. A program can import it, if something that it uses needs it. In a finding the class has this name, and the name in the library is the type of TypeScript: `Request<{ id: string; }, Body>`.
- **The same class.** Two choices with the same types are one class, through whatever import, function or alias they come. Two types without a name are the same if they have the same fields with the same types and each one fits the other. `any` is `unknown` here, because both are an `Unknown` in the program: a `Box<any>` is a `Box`.
- **Different choices** are two classes, and nothing converts one to the other. TypeScript lets a `Box<string>` be a `Box<unknown>`, and a `Box<any>` be a `Box<string>`. Here an input with one of them does not take the other. It is refused, and never read with the wrong types.
- **Classes that contain themselves.** `next(): Node<T>` is the class itself. `next(): Node<Node<T>>` is a new class each time, without an end. So a type with more than five types inside of each other is left out with the reason `types inside of each other without an end`.
- **Base classes.** `asBase()` gives the base class with the types of this choice: for `class Names extends List<string>` it is `List_string`.
- **Constructors and static methods.** Only the class of the bare name has a constructor and static methods, because the program imports them by this name. A `new Store()` has `unknown` where nothing else is known, so its `set` takes an `Unknown`. A static method that names a type parameter of its own, `of<T>(value: T): Box<T>`, is left out, like every function whose result is a class for a type that the caller chooses. The program cannot say `Box<T>`, and `new Box<string>()` is SIG03. A function without such an input, `make<T>(): Box<T>`, gives the choice for the default.

**Absence and type parameters.** `get(key: K): V | undefined` gives `V | null`. If `V` is itself `string | null`, both kinds of absence are one. That is so in TypeScript too, where `V | undefined` is then one union, so the description loses nothing. `Unknown` can be empty itself, so `{} | undefined` is `Unknown`. If `V` is `Unknown`, the backend keeps the outer absence apart (section 7 of [values.md](values.md)).

**Type parameters.** A class whose only parameter is `K extends string` can be a `Store<"a" | "b">` of the library. Its type here has no place for `"a" | "b"`, so a method cannot take a `K`. A parameter that no used input mentions stands for its default, else for its bound, else for `unknown`. So `setTimeout<T = void>(delay)` gives `Task<void>`. What a parameter of a function stands for is put into the types of the inputs and the result before their forms are asked for, so TypeScript computes them: `addDays<D extends Date>(date: D | string)` takes a `Date`, and a result `Answer<T>` with `T = null` is an `Answer<null>`. `instantiate` in types.mjs does it.

## 5. The inputs of a signature

**Places.** An ordinary input has one place. `...rest` has places by its type:

| Type of `...rest` | Places |
| --- | --- |
| `T[]`, `any` | any number, each with `T` or `any` |
| a tuple `[A, B?, ...C[]]` | one with `A`, one with `B` that can be left out, and any number with `C` |
| a union of these | those of each part, one after the other, as if they were signatures of their own |
| a type parameter with one of these as its bound | those of the bound |
| `[...A[], B]`, another type parameter and everything else | not known |

A signature whose places are not known is left out without its inputs, so it rules nothing out. A later signature with a call that it could take is left out too, for the inputs in front of `...rest` are known. The fewest inputs of a call go up to the last place that is required. An input in front of it that can be left out is then given as `T | null`.

**`this`.** The output calls an exported function without an object, a method with its object and a static function with its class. An input named `this` is no input of the description. Its type has to accept that object, and for an exported function and a function as a value the value `undefined`, as `void` and `unknown` do. Otherwise the signature is left out with this reason and its inputs, so that no other signature passes over it. A function of the program never uses `this`, so it can be given for every such type. A method that an object can lack (`close?(): void`) is not read as a value, because a call of the value would have no object.

## 6. Several signatures

TypeScript takes the first signature that accepts the arguments. Its order is not always the written one: signatures with an input whose type is written as one literal (`"end"`, `1`, `true` or `null`, not a union or an alias) come first. `ordered` in signatures.mjs does the same as `reorderCandidates` of TypeScript 6. The link keeps the number of the signature as it is written. For each signature in this order, each number of inputs and each choice of parts of the unions there is one candidate:

1. An earlier signature that accepts the same inputs is the one that TypeScript takes. Then this candidate is never called and is dropped. Values of a fixed list are tested one by one, and only those that are left stay.
2. Two candidates with the same inputs in Tsonic, where the names of the inputs of a function do not count: the first one stays, with its values. The second one is left out with the reason `another signature has the same inputs in Tsonic` and with those of its values that the first one does not have. So `f(x: "a"): string` and `f(x: "b"): number` give `f` for `"a"`, and the call with `"b"` is refused with that reason. If the result of a candidate has no form, that is its reason, also if its inputs are the same as those of another one. If the second one has no such values, nothing is said about it: an omission would also refuse the calls of the first one, and TypeScript takes the first one for every argument that both accept. After `on(event: "end", …)`, `on(event: string, …)` is such a case. A call with another text is refused, because the texts of the first one are known.
3. `null` is a value of its own in these tests. If an earlier signature receives it, and all other inputs fit there too, the candidate loses `null` and keeps the rest. So `f(x: null): [number, number]` and `f(x: string | null): string` give `f` for a text, and `f(null)` is refused with the reason of the first one.
4. If an earlier signature would accept some of the inputs and it cannot be said which, the candidate is left out with this reason. An open type parameter is such a case, unless the input fits for no type at all: a text is no `T extends Stream` and no function `(x: T) => void`. That is tested with `any` for every type parameter. An earlier signature with a field that can be left out is another one, if the type of the candidate has no such field: TypeScript first looks for a signature for whose inputs the arguments are subtypes, and there such a field is required.
5. If an earlier signature takes some fixed values of a text or a number where the candidate takes any, the candidate stays. The calls with these values belong to the earlier one. If its result does not fit the result of the candidate, the values are left out of the candidate with the reason `an earlier signature takes these values`. So after `f(x: string): string` and `f(x: "end"): [number]` a call `f("end")` is refused, `f("start")` is a text, and a text that is not known is refused. In TypeScript such a text gives the result of the first one, which can be wrong when the program runs.

## 7. What is known about something left out

An omitted signature has one entry for each input. Each entry is a list of what the input can be. If no row of the list can be the argument of a call, the signature is ruled out. A type in a row has no `owned` around it, because who owns the value does not matter for a call that is refused.

| Row | Meaning |
| --- | --- |
| `{ text, kind, values }` | a type of Tsonic, what kind of value it is, and the values if there is a list |
| `{ kinds, native }` | a type without a form. `kinds` says which arguments could be meant: `text`, `number`, `truth`, `list`, `function`, `object`, `null`. An empty list means none. |

The kinds are those whose values TypeScript accepts for some choice of the type parameters: a text is no `object`. If that is not known, the first six are in the list. If one input has only empty lists, no call of a program can mean this signature. It is then only stated, without its inputs, if nothing else has its name ([command.md](command.md), section 5). `null` is there if the input can be `null` and no other row has a type with it. An input that can only be `null` or left empty (`null`, `undefined`, `void`) has no type in Tsonic, so its one row is `null`: the candidate is left out, and a later signature that takes `null` does not pass over it. [command.md](command.md), section 7, says which calls these rows become. An example is `f(x: string): string` and `f(call: SomeFunctionWithTwoSignatures): string`: the second one is left out with the kind `function`, so `f("a")` is not affected and `f(() => …)` is refused with the reason.

**A type without a form beside one with a form.** An input of one signature can be `string | Iterable<…>`. A text is passed as a text, whatever other part of the union it also fits, so `text` is no kind of the other parts then. The same holds for `number` and `truth`. It holds for `list` only if no later signature takes this number of inputs: the program can have a list that only the part without a form takes, and it must not reach a later signature. **Example:** `writeFile` of `fs/promises` takes `string | Uint8Array | Iterable<string | Uint8Array>`. Without this rule every call with a text would be refused.

**`escapes`** is stated for every input that is lent and is not a text, a number, a truth value or one of these or `null`. It is `no`: a list is copied, and an object of the library is passed as another name for it, which is no loan. For an input that the result names as its origin it is `result`.

**The origin of a result.** The frontend asks which inputs a result can come from if it is a function or has an open type, because such a value can hold a loan. JavaScript holds its values itself, and the library gets no loan: texts and numbers are values, a list is copied, and an object of the library is another name for it. So every answer is true, and `libraries/origins` takes the one that restricts a program least:

| Input | Text for such a result |
| --- | --- |
| a value that is copied when it is given: a text, a number, a truth value, an `Unknown`, an object of the library, `null` | `owned<…>`. A program gives it in the same way, and the result does not depend on its variable. |
| the object of a method | `this: owned<C>`, for the same reason. So `open().reader()` works, and the function can outlive the variable. |
| a task that the library gets | as always. It holds no loan. |
| a function of the program | It is `owned` already and holds no loan, because the library can keep it. It is the origin if there is one. |
| a list, bytes, an error, a `T` | If there is no function, the first one is the origin, and one with a type parameter goes before the others. Then the result cannot outlive this variable. |

So `log(name: string): (text: string) => void` becomes `log(name: owned<string>): (text: string) => void`, and `map<T, U>(list: T[], call: (x: T) => U): U[]` becomes `map<T, U>(list: T[], call: owned<(x: T) => U>): origins<U[], call>`. A `Task<T>` needs no origin.

**Functions as inputs of functions.** An input that contains a function is `owned` on both sides: where the library calls a function of the program, and where the program calls a function of the library. So `cors(): (url: string, next: owned<() => void>) => void` fits `use(layer: owned<(url: string, next: owned<() => void>) => void>)`, the library can keep `next`, and a function of the program can use its `next` after an `await`. The reader counts the inputs of the functions in a result in the order of the text that it writes (part 14, section 9 of the specification), and states `calls` and `accepts` for each one that contains a function.

A function that the library gives has its text from the same rules. For a function of the program that the library calls, the result names all inputs, `(a: T, b: T) => origins<T, a | b>`, because the program decides which one it gives back.

## 8. Conversions

A link has the native module, how the export is reached, the kind (`function`, `method`, `static`, `new`, `read`, `write`, `base`, `data`, and `make` for the constructor of plain data), the types of TypeScript for its inputs, and one conversion for each input and the result:

| Conversion | To the library | From the library |
| --- | --- | --- |
| same | the value | the value |
| text | the value | checked |
| nullable (of, empty) | `null` as `null` or `undefined`, as the type says | both become `null` |
| bytes | the part, copied | copied |
| list (of) | a new array | a new list |
| data (id) | a new object with the fields that are not `null`, and the fixed ones | |
| function (inputs, result, rest) | a function that converts its inputs from the library and its result to it | the opposite |
| promise (of) | a `Promise` that the task settles | |
| task (of) | | an object that a task can wait for |
| error | the error | any thrown value as an error with a text |
| unknown | the value | `undefined` as `null` |
| type (index) | that of the type argument | the same |
| union (of) | by the part of the union | the first part whose test fits |

`Unknown | null` has two empty states, and JavaScript has two empty values. If the type of the library says `undefined` for "nothing", only `undefined` is the absence, and `null` is an `Unknown` that holds nothing. If it says `null`, or both, each of them is the absence.

The conversion of a type argument follows from the type that the program has there: text for `string`, bytes for `uint8[]`, and so on. It is the same for every read and call of that object.

## 9. Tests

    test/
      libraries.test.mjs      the forms, the choice of signatures, the names, Node's modules and the packages below
      library-links.test.mjs  the links of the packages and of Node's modules, carried out on Node
      libraries/
        carry.mjs             carries out the links with the conversions of section 8, on Node itself
        projects.mjs          makes projects with packages, and what the tests ask of them
        packages/             packages that the test copies into a node_modules folder
          texts/              ESM: generics, callbacks, promises, live exports, signatures chosen by a field
          page/               CommonJS with `export =`: a class that can be called without `new`, a namespace, a type of `texts`
          tree/               a default export, data that contains itself

Three proofs: TypeScript takes for each described call the signature that its link names. The described calls give on Node what a direct call gives. The text of each module has no error of syntax, and each name in it is declared there or comes from `refers`.
