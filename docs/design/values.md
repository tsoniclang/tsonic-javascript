# Low-level design: lists, slices, text, maps and sequences

How the values of parts 15, 17 and 18 of the [design of the compiler](https://github.com/tsoniclang/tsonic/tree/main/spec/current/lld) look in JavaScript. [From Program to the tree](layout-and-emit.md) describes all other values.

State: everything here is built and tested. The numbers are from small tests with Node 26.13.1, each case in a process of its own and the middle one of three runs. Some of these arrays may not have been made at all, because Node saw that nobody keeps them. So they are measured again: with arrays that are kept, `int64` over the full width, rounding of `float32`, the largest memory and the time of the collector.

## 1. Arrays and lists

| Element | `T[N]` | `T[]` |
| --- | --- | --- |
| `uint8` | `Uint8Array` | an object `{ data, count }` with a `Uint8Array` that grows by doubling |
| every other type | an array | an array |

One form for each type of element, so that a function with a `Slice<T>` sees only one kind of storage. A function that got both kinds took 1.0 ms where one kind took 0.5 to 0.6 ms.

| Case | Array | Typed array |
| --- | ---: | ---: |
| 200,000 times `int32[2]`, made and read | 0.1 ms | 10.4 ms |
| `int32[4096]`, 60 times made, filled and read | 0.5 ms | 0.7 ms |
| `float64[4096]`, the same | 0.8 ms | 1.3 ms |
| 1,000,000 `int32`, made, filled and read | 1.9 ms | 3.1 ms |
| 1,000,000 times `add` of a `uint8` | 3.7 ms | 2.6 ms |
| 100,000 times `int64[2]`, made and read | 0.3 ms | 9.7 ms |
| `int64[4096]`, made, filled and read | 0.11 ms | 0.03 ms |

- `uint8` is a `Uint8Array` because of memory, one byte for each element, and because the functions of Node take and give this form. A small one is slow to make, as the first row shows for `int32`.
- `int64` in large arrays is the one case where the array is clearly slower. Open: whether that matters in a program.
- The form is the same everywhere, also for an external function, for the value of a `Mutex` and for a constant.
- `new int32[4096]()` is `new Array(4096).fill(0)`, so the array has no holes. For `int64` and `uint64` the value is `0n`, for `float64` it is `0`. For `new int32[2][3]()` each row is an array of its own, never the same one twice: `new Array(3).fill(null).map(() => new Array(2).fill(0))`.
- `Atomic` and `Mutex` keep their typed arrays and their layout in shared memory. The form of a value that is loaded from it does not change them.
- `pop` and `remove` give the element to the caller, who owns it from then on. `clear`, a `resize` to fewer elements and the end of the list release what they contain. The order is that of the common specification. If growing fails, the list is as before.

| Operation | List in an array | List of `uint8` |
| --- | --- | --- |
| element | `x[i]` | `x.data[i]` |
| `[a, b]` | `[a, b]` | `makeBytes(new Uint8Array([a, b]))` |
| `count` | `x.length` | `x.count` |
| `add(v)` | `x.push(v)` | `addByte(x, v)` |
| `pop()` | `x.pop() ?? null`, for an `Unknown` `foundUnknown(x.pop(), tag)` | `popByte(x)` |
| `remove(i)` | a test that calls `bounds`, then `x.splice(i, 1)[0]` | the same test, then `removeByte(x, i)` |
| `exchange(i, j)` | `exchange(x, 0, x.length, i, j, …)`, as for an array and a slice | `exchange(x.data, 0, x.count, i, j, …)` |
| `clear()` | `x.length = 0`, or the release of the list if the elements need one | `clearBytes(x)` |
| `reserve(n)` | nothing, because JavaScript has no such operation. `n` is still computed. | `reserveBytes(x, n)` |
| `resize(n, v)` | `resizeList(x, n, v, copy, release)` | `resizeBytes(x, n, v)` |

- `x.pop()` gives `undefined` only for an empty list, because an element is never `undefined`. An element that can be `null` has no `pop` in the language.
- `copy` and `release` are the functions of the element type, or `null` if a copy is the value or nothing has to be released. Each new element is a copy of its own.
- **Release.** An array or a list is released from its last element to the first. The element is taken out first: `while (value.length !== 0) release(value.pop());`. If the release of an element can throw, `cutList(value, 0, release)` of the runtime does the same, goes on after an error and throws the last one at the end. So an array that is released is empty afterwards, and nobody can release an element twice. `resizeList` ends with the same function.
- `clear` and `resize` can end with such an error. The operation then has an edge `released`, as a `Write` has for the value before it.

## 2. Slices

A `Slice<T>` is one object `{ data, start, count }` in every place: as an input, a result, in a field, in a capture. It is made where a part or a whole array is lent, and it never changes.

| Tsonic | Output |
| --- | --- |
| an array or a list where a slice is wanted | `{ data: row, start: 0, count: row.length }` |
| the same for a list of `uint8` | `{ data: list.data, start: 0, count: list.count }` |
| `row.slice(p)` | `checkPart(row.length, 0, p, …);`, then `{ data: row, start: p, count: row.length - p }` |
| `row.slice(p, q)` | `checkPart(row.length, p, q, …);`, then `{ data: row, start: p, count: q - p }` |
| a slice where a slice is wanted | the same object |
| `part.slice(p, q)` | the same with `part.data`, `part.start + p` and `part.count` |
| `const [low, high] = row.split(p)` | `checkPart(row.length, 0, p, …);`, then `low = { data: row, start: 0, count: p }` and `high = { data: row, start: p, count: row.length - p }` |
| `part.split(p)` | the same with `part.data`, `part.start` and `part.count` |
| `part.exchange(i, j)` | `exchange(part.data, part.start, part.count, i, j, …)`. It checks `i` and then `j`, and calls `bounds`. |
| `part.count` | `part.count` |
| `part[i]` | `part.data[part.start + i]`, after the check of `i` against `part.count` |
| `parts.join(b)` | `joinPart(parts, b)` |
| `string.fromBytes(part)` | `decodeText(part)` |

- An earlier version of this design gave a slice to a function as three inputs. 200,000 calls with a part of 16 elements took 1.4 ms with three inputs and 1.6 ms with an object; a copy of the part took 4.3 ms and `subarray` 5.4 ms. The difference does not pay for a second form, which every function value, table of an interface, closure and result would have to know.
- `checkPart` looks at the end first and fails with `Bounds`, then at the order and fails with `Order`, as the interpreter does. With `p` alone, `p` is checked as an end.
- **A loan of a slice is the object itself**, also a loan for change. It never has an address: no operation replaces what such a loan refers to, because a slice cannot be stored by itself. A `TargetStep` to a slice does nothing.
- **An element of a slice** has the address `part.data` and `part.start + i`. So a loan for change of an element works as for an array.
- An expression of an element uses the slice twice. So a temporary that is the beginning of such a place gets a variable.
- The storage cannot change while the slice lives, so `data` of a list of `uint8` can be in it.
- An array whose elements can be changed through a slice counts as changed for `layout/fixed`, because the part for change is made from it.

## 3. Loops

| Goes on by | Output |
| --- | --- |
| a number | the loop with an index that one would write by hand. No check, except for `at` of a class. |
| cursor in a text | `codePointAt(i)`, then one or two units on. 0.2 ms for a text of 80,000 units, where the iterator of JavaScript took 0.9 ms. |
| cursor in a map or a set | the iterator of `values()` |
| step of a sequence | `next()` of the generator |

The frontend writes the first two with operations that exist: a comparison, a loan of the element, an addition. Only the step of a sequence is an operation of its own, `Advance`:

    for (;;) {
        const next = numbers.next();
        if (next.done) break;
        const item = next.value;
        …
    }

The block of the end is written inside the `if`. It leaves in every case, so what follows needs no `else`. The sequence stays in its variable. On the edges `failed` and `ended` it is gone, so nothing closes it there. `yield*` is the same loop with a `yield` in it.

## 4. Text and positions

- `string` is the text of JavaScript. A text from outside that contains half of a surrogate pair is refused where it comes in.
- `upper` and `lower` have the letters of Unicode 17.0 (part 18 of the frontend, section 1). Node 26.13.1 and 24.24.0 have this version, and the oldest one, 22.18.0, has 16.0. `letters.mjs` asks once when it is loaded whether the platform knows U+16EBB. If it does, the two functions are `toUpperCase` and `toLowerCase`. If not, they correct what is different: 28 letters that get an upper case and 28 that get a lower case, and the characters that decide which `Σ` is at the end of a word. A text without them costs one search with a pattern more, and only there. The file has 2 KB. The result has to stay that of 17.0 on a Node with a later version too. No such Node exists yet, and the file does not correct one: it would know more letters than the language. `test/letters.test.mjs` fails there. Then the file gets the other direction, before that Node is supported.
- `Position` is an object `{ text, at }` with a number in UTF-16. It never changes. A walk through a text with one object for each step took 0.3 ms, with plain numbers 0.2 ms.
- An operation with a position of another text fails. The check compares the two texts with `!==`, which is quick for the same object. A comparison of two positions checks this too and then compares the numbers. It can be left out where the program says that the position belongs to the text; the frontend does not say it yet.
- Open: a local position whose text is known could be the number alone. That is done only if a whole program shows a difference.
- `join` on a list and `+=` in a loop took the same time for 200,000 parts, so `+=` needs no other form.
- **Joining.** Core joins all parts at once (`Join`). The output is `a + b + c`. If neither of the first two parts is a text, it begins with `""`, because `+` would add two numbers. A truth value, a whole number and a text are written as they are. A `float64` is `showDouble(x)` and a `float32` is `showSingle(x)`.

| Operation | Output |
| --- | --- |
| `isEmpty`, `contains`, `startsWith`, `endsWith` | `x === ""`, `x.includes(y)`, `x.startsWith(y)`, `x.endsWith(y)` |
| `byteCount`, `characterCount`, `compare`, `trim` | `countBytes(x)`, `countCharacters(x)`, `compareText(x, y)`, `trimText(x)` |
| `upper`, `lower` | `upperText(x)`, `lowerText(x)` |
| `split(y)` | `x.split(y)` if `y` is a constant that is not empty, else `splitText(x, y, …)` |
| `join` of a list | `x.join(y)` |
| `toBytes`, `fromBytes` | `encodeText(x)`, `decodeText(b.data, 0, b.count)` |
| `start`, `end`, `find`, `findLast` | `startOf(x)`, `endOf(x)`, `findText(x, y, 0)`, `findLast(x, y)` |
| `find` from `p` | `findText(x, y, placeIn(x, p, …))` |
| `slice(p)`, `slice(p, q)` | `x.slice(placeIn(x, p, …))`, `sliceText(x, placeIn(x, p, …), placeIn(x, q, …), …)` |
| `offset16`, `at16` | `placeIn(x, p, …)`, `placeAt(x, n)` |
| `after`, `next`, `previous`, `code` of a position | `afterText(p, y)`, `nextPlace(p)`, `previousPlace(p)`, `codeAt(p)` |
| `parse` | `readInteger(x, low, high)`, `readWide(x, low, high)`, `readDouble(x)`, `readSingle(x)` by the type |
| `fromCode` | `textOfCode(n)` |
| in a loop over characters | `x.length`, `x.codePointAt(i)`, `code > 0xffff ? 2 : 1` |

`…` stands for `operation, site, start, end`. The texts of a `slice` are both checked before the order of the positions.
- Numbers as text: `String(x)` for whole numbers and `float64`, with a test before it for `-0`, which JavaScript writes as `0`. The same test comes before `float32`, which needs the shortest digits for its own width, from a runtime file. `toExponential` finds them. In the middle between two texts it takes the larger one, and the rule of the language is the even one, so the runtime decides this case itself. Constants from the compiler have the same text.
- Measured for the runtime file, 200,000 texts: `String(x)` 100 ns for each, the text of a `float32` 230 ns, reading a `float32` 125 ns and `Number(text)` 45 ns. The order by characters takes 27 ns for a text of 10 characters, and `<` 12 ns.

## 5. Maps and sets

| | Form |
| --- | --- |
| `Map<K, V>` | a `Map` from the key to an entry `{ key, value }` |
| `Set<K>` | a `Set` |

- **Reason for the entry:** the value has a place. A loan for change of a whole value is the entry with the key `"value"`, like every other loan with an address. `entry.key` and `entry.value` of a loop are read from it, and no pair is made. A change of a value looks the key up once.
- Counting 200,000 words took 3.9 ms with an object for each entry and 4.4 ms with `get` and `set`. The object needs more memory. That has to be measured with a large map.
- JavaScript keeps the order of adding, and a removed entry leaves no gap for the program. A loop over 2,000 entries that were left of 200,000 took 0.01 ms.
- Keys are numbers, truth values and texts, and `===` is their equality in JavaScript too, also for a `bigint`. Fractions are no keys.

| Operation | Output |
| --- | --- |
| `new Map()`, `new Set()` | the same |
| `m.count` | `m.size` |
| `m.has(k)` | `m.has(k)`. The `Find` gives the truth value, and the question whether it found something is this value. |
| `m.get(k)` as a loan | `m.get(k)`: the entry, or `undefined`. The question whether it found something is this value, and it is only asked in a condition. Then `.value`, or `null`. |
| `m[k]` | `entry(m, k, …)`, which fails if there is none, and then `.value`. The entry is what the slot of the `Find` holds. |
| `m.get(k)` | `get(m, k) ?? null`, then a copy if the type of the result needs one |
| `m.set(k, v)` | `put(m, k, v, release)`. `release` is `null` if a value needs none. |
| `m.replace(k, v)`, `m.remove(k)` | `replace(m, k, v) ?? null`, `take(m, k) ?? null` |
| `s.add(k)`, `s.remove(k)` | `include(s, k)`, `s.delete(k)` |
| `m.clear()` | `m.clear()`, or `clearMap(m, release)` if the values have something to release. A map releases itself in the same way. |
| `m.reserve(n)` | nothing |

- Whether a key is there is asked of the entry, never of the value, which can be empty itself. `get`, `replace` and `take` give `undefined` if there is no entry, and no value is that. For values of the type `Unknown` the result is `foundUnknown(get(m, k), tag)`, because `Unknown | null` has two empty states.
- **`put`** stores the new value and then releases the old one. The rule of the language is the other way round. The difference cannot be seen: what runs during the release has no way to the map, because `set` has it for change. In this order the map is complete also if the release fails. Replacing keeps the entry and its place.
- **`clearMap`** takes the values out, empties the map, and releases from the last to the first. It goes on after an error and throws the last one, as `cutList` does.

**The loop.** An entry of a loop is a cursor: an object `{ rest, done, value }` with an iterator of the platform. `first(m)` makes it, and `following(c)` moves it on and gives it back, so one object serves the whole loop. The question whether there is an entry is `!c.done`. The key is `c.value.key`, the value `c.value.value`, and the key of a set is `c.value`. `emit/source` knows which slots hold a cursor: the results of `first` and `following`, the slot of the loop, and copies of it. Every other entry comes from a `Find`.

## 6. Sequences, tasks and errors

- `Sequence` stays a generator. An item is `next().value`, the end is `next().done`, so an item `null` is not the end.
- `AsyncSequence` is an object of `runtime/sequence.mjs` with `next()`, which gives something to wait for, and `close()`. It keeps the state from the table in part 15, section 3. For a caller in JavaScript, `Symbol.asyncIterator` gives another object: its `next()` gives a `Promise` of `{ done, value }`, and its `return()` closes the sequence once. Both share the state, so `SequenceBusy` holds for both.
- An `async` method is a function with `startTask`, as an async function is.
- `error.message` is the field of the JavaScript error. For a failure of the language it is the text that the common specification gives, and `error.category` has the name of the failure. What a library throws can be any value. It becomes an `Error` with a text where it arrives.

## 7. Values of a library

- `Unknown` is the value itself. `undefined` becomes `null` where it comes in, because the language has one state for both and `void 0` marks empty storage here.
- A union with `Unknown` always has tags, also after type arguments are put in. Absence of the union stays `null`, and an `Unknown` that holds nothing is `{ tag, value: null }`. An object of a library that itself has the fields `tag` and `value` is inside such an object and is never read as one.
- A handle is the object itself. A copy of it is the same object, two handles are compared with `===`, and it never goes to another thread. In `layout/shape` it has a form of its own and not that of a class, because the program sees no field in it.
- Options and other plain data are a class of the category `value`. In the program such a value is an object with all fields of the class, like any other class. For the library it is a new object with the fields that are not `null` and with the fixed ones. A result of this kind is a handle, and its fields are read when the program asks.
- An array that a library returns is copied into a list, because the library may keep it. The other direction is copied too (section 4 of [the reader](libraries.md)). For bytes, the visible part is copied into a new plain `Uint8Array`. The `slice` of a `Buffer` would share the memory, and that of `Uint8Array` would give a `Buffer` again, so the list would have two kinds of storage.
- A `Promise` becomes an object with `take` and `close`, for which a task can wait. `close` ends the waiting and not the work of the library. An error that comes later is ignored then. A task that a library gets becomes a `Promise`.

**Conversions and types.** A conversion is applied together with the type that the program has at this place. The type says what the conversion does not say again: whether the value is a list or a slice of one, whether a union has tags and which number each of its types has, and which class plain data has. So a link has no second description of these forms that could differ from the first.

| Value | From the library | To the library |
| --- | --- | --- |
| list | `value.slice()`, or `value.map(item => …)` if the elements change | the same, for a slice `v.data.slice(v.start, v.start + v.count)` |
| list of `T`, if `T` is `uint8` | `bytesOfNumbers(value)`. The library has an array of numbers and the program the storage of bytes. | `copyNumbers(v.data, 0, v.count)`, for a slice with its start and end |
| value of type `T` | the value itself, in both directions. The library got it from the program and knows nothing about it. | |
| bytes | `bytesFrom(value)`, a list of `uint8` with a copy | `copyPart(v.data, 0, v.count)`, for a slice `copyPart(v.data, v.start, v.start + v.count)` |
| plain data | does not occur | a function of the module for each class, below |
| task | `awaitPromise(value, receive)` | `promiseOf(value, give)`, each with an arrow that converts the result, or `null` |
| error | `errorFrom(value)` | the error |

**Plain data.** The module has one function for each class of plain data that it gives to a library:

    function give(value) {
        const made = { path: value.path, withFileTypes: true };
        if (value.recursive !== null) made.recursive = value.recursive;
        return made;
    }

The constructor of such a class is no function of the library either. The module writes it: `function MakeDirectoryOptions() { return { recursive: null, mode: null }; }`. Its inputs are the required fields in their order.

**Members.** A method gets its object as the first input: `function isFile(self) { try { return self.isFile(); } … }`. A constructor is called with `new`, and a static function is a member of what the import gives. A field of a handle is read by one function and written by another. `asBase` returns its input.

**A call.** For each function of a library that an output module uses, the module has one function of its own. It converts the inputs, calls, converts the result, and turns whatever is thrown into an `Error`:

    import { readFileSync } from "node:fs";
    import { errorFrom, textFrom } from "./runtime/library.mjs";
    function readFileSync_1(path, options) {
        try {
            return textFrom(readFileSync(path, options));
        } catch (error) {
            throw errorFrom(error);
        }
    }

It is used for every call and wherever the program uses the function as a value. The conversions are written into it, so nothing is looked up when the program runs. An import is written once in each module, also if several functions come from the same object.

- **Reason for a function of its own:** an expression at the call has no place for the `try`, and a handler around the call would catch the errors of other code too.
- An error of the program that passes through a library on its way back is the same object afterwards, because `errorFrom` keeps an `Error` with a text.
- **A function of the program** that a library gets is passed itself if nothing has to be converted, for example `(index: float64) => void`. Else it is an arrow that converts, a new one each time it is passed. So a library cannot find it again by its identity then. If the last input is `...args`, the arrow takes the rest in the same way, and the program gets one list.
- **A function of a library** that the program gets is an arrow in every case, because what it throws has to be converted.
- `null` and `undefined` from a library become `null` with `??`. For the other direction the link says which of the two the library expects.
- **A union** from a library is converted by the part whose test fits: `typeof` tells a text, a number, a truth value and a function apart. `Array.isArray` tells a list, and `instanceof` bytes and an error. An object of the library is what is left. If the union of the program has no tags, only parts with a conversion are tested. If it has tags, because two of its types are objects for JavaScript, the value gets its tag here and loses it on the way out. A type that has a constructor signature is not in a union: `typeof` calls such an object a function.

## 8. Files

| File | Owns |
| --- | --- |
| layout/shape | the form of an array, a list, a slice, an index and a position |
| layout/shape, layout/fixed, layout/release, layout/thread | maps and sets in their answers |
| emit/array | arrays and lists from their elements or with zeros, and the typed array of a number type |
| emit/list | operations of a list |
| emit/text | operations of a text and of a position, and `Join` |
| emit/slice | a slice of the whole and of a part |
| emit/map | operations of a map and a set |
| emit/pattern | patterns and matches (section 10) |
| emit/unknown | the operations of an `Unknown`: a test and a reading for each type |
| emit/body | the step of a sequence, because it contains a block |
| runtime/array.mjs | `change` for a constant, `cutList` and `resizeList` |
| emit/library | the function of a module for a function of a library, and the conversions of section 8 of [the reader](libraries.md) |
| runtime/bytes.mjs | a list of `uint8`: make, add, take away, change the size, copy from and to a library |
| runtime/slice.mjs | the check of the two ends of a part, and `join` of a slice |
| runtime/text.mjs | what JavaScript does not have: order by characters, counts, `trim` by the rules of Unicode, numbers of `float32`, reading numbers, UTF-8 |
| runtime/letters.mjs | `upper` and `lower` with the letters of Unicode 17.0 |
| runtime/position.mjs | `Position` |
| runtime/map.mjs | entries, the cursor of a loop, and the operations of section 5 |
| runtime/pattern.mjs, runtime/pattern-text.mjs | matches; a pattern from a text (section 10) |
| runtime/sequence.mjs | `AsyncSequence` |
| runtime/promise.mjs | a `Promise` as something a task waits for, and a task as a `Promise` |
| runtime/library.mjs | a text and an error of a library, and the methods of `Unknown` |

*Written* means for a runtime file: with its tests in `test/values.test.mjs`, and in the list of the runtime.

**Names of the errors.** The categories of `fault.mjs` are the names of the faults of the frontend (`@types/operators`), and the messages are its texts. `test/runtime.test.mjs` reads both from that file and compares them with every function here, so neither side has one more. `Foreign` is a position that belongs to another text, `Order` a part whose end is before its start, `Separator` an empty separator of `split`. An end of a part of an array or a list that is not inside of it is `Bounds`. `LockReentry` is a lock that its own thread holds. `Key` is `m[k]` without an entry, and `Group` a group that a pattern does not have.

**The state of an `AsyncSequence`.** The body is a generator. It yields a task to wait for it, and an `Item` to give an item. `startSequence(frame, release)` makes the object; `release` drops an item that nobody took. The states are `idle` (not started, or at an item), `running`, `waiting` for a task, and `ended`. One request can be open.

- `next()` opens the request and runs the body until it waits, gives an item or ends. It gives the sequence itself, which has `take(consumer)` like a task. So a step makes no object besides its item. A second `next()` while a request is open is `SequenceBusy`.
- The outcome is delivered in a microtask, once. So 100,000 items that are ready do not grow the stack.
- `close()` ends the waiting, releases an item that was not delivered, and runs the cleanup of the body. An open request gets the end. The body that waits for the item owns the sequence, and closing that body closes what it waits for, which is the sequence. This is the edge `closed` of `Advance`.
- Inputs of a body that has not started are released as for a `Sequence`: if there are any, the body begins with a `yield`, and the function calls `next()` of the generator once before `startSequence` gets it.

## 9. Proofs

Named cases: `-0` in both widths, in a template and as a constant; an element used after `pop` is released once, after that use; a list of 3 bytes with room for 8; a part of a part; a map entry that is missing and one with an empty `Unknown`; a `Buffer` that shows a part of a larger one; an external function that expects a typed array.

1. Every operation in the comparison with the interpreter of the frontend, with random programs.
2. Loans of elements, parts, halves and entries, in the test of the loans (every loan is an address there).
3. The programs of part 18, section 8.
4. Each table above again as a cost test, and a program written by hand beside it.

## 10. Patterns

The rules are in part 19 of the frontend.

| | Form |
| --- | --- |
| `RegExp` | an object `RegExp` of JavaScript with the flags of the program and `d`, `g` and `u` |
| `Match` | the array that `exec` gives. It has the text that was searched, the groups and their places, and nobody changes it. |

- **A literal** is a constant of the module: `const pattern = /\d+/dgu;`. Two literals with the same text and flags are one constant. The text is the one of the source. It is right there too, because the ends of a literal are the same in both languages.
- **The place** in the object, `lastIndex`, is set immediately before each `exec`. An operation that goes on after a match keeps its own place, and moves it on before it calls the program. So nothing is read from the object later.
- **`exec` gives a new array each time**, so a match needs no copy. A group that took no part is `undefined` there and becomes `null`. The names are looked up as own fields, because a match that goes to another thread gets an ordinary object for them.

| Operation | Output |
| --- | --- |
| `r.test(t)`, `r.find(t)` | `test(r, t)`, `search(r, t, 0)` |
| `r.find(t, from)` | `search(r, t, placeIn(t, from, …))` |
| `r.findAll(t)` | `matches(r, t)`, a generator |
| `t.replace(r, by)`, `t.replaceAll(r, by)` | `swap(t, r, by)`, `swapAll(t, r, by)`. `by` is put in as it is. With a function, `rewrite` and `rewriteAll`. |
| `t.split(r)` | `divide(t, r)` |
| `m.text` | `m[0]` |
| `m.start`, `m.end` | `matchStart(m)`, `matchEnd(m)`: a `Position` of the text that was searched |
| `m.group(n)`, `m.groupStart(n)`, `m.groupEnd(n)` | `groupText(m, n, …)`, `groupStart(m, n, …)`, `groupEnd(m, n, …)`. For a name `namedText`, `namedStart` and `namedEnd`. |
| `new RegExp(t, flags)` | `createPattern(t, flags)` |

- **`split` does not use `split` of JavaScript.** That one puts the groups between the parts, and makes a new object for each call.
- **An empty match** at the place where the last one ended goes on by one character, not by one unit.

**The reader.** `createPattern` asks `src/patterns` of the frontend whether the pattern is right, and only then makes the object. So an engine that knows more changes nothing. When this repository is built, the compiler that was just built compiles these files as a library. `scripts/pattern-reader.mjs` puts the output modules and the functions of the platform that they use into one file, `dist/runtime/reader.mjs`: each module becomes a function that gives its exports, in the order of their imports. A program gets this file only if it has a `new RegExp`. The message of the `Error` is the reason of the reader.

## 11. Loans between the output and a caller outside

This is the rule for JavaScript that calls an exported function itself. The manifest says for each input and for the result which of the two forms it has.

| In the manifest | What it is |
| --- | --- |
| `Direct` | the value. The function can change an object or a list that it gets, and the caller sees it. It never puts another value in its place. |
| `Location` | a place: a base and a key, so that `base[key]` is the value. The function can put another value there. |

1. **An input that is a `Location` takes two arguments**, the base and the key, in the position of the input. The base is any object or array that has the value under this key. The key is always passed, also if every call inside of the program has the same one. For a value in a variable, `const cell = [value]; put(cell, 0); value = cell[0];` does it.
2. **A result that is a `Location` needs one argument more**, after all others: an array. The function returns the base and puts the key into element 0 of the array: `const keys = [], base = pick(…, keys); base[keys[0]] = value;`. The array can be used for the next call.
3. **The caller answers for the place.** It exists before the call and keeps a value of the declared type. Two inputs of one call do not name the same place or a part of it, if one of them is for change. The compiler proves this for its own calls and does not check it here.

A loan is a `Location` only if something in the program replaces the whole value through it. So a change of the body of a function can change the form, and a caller reads the manifest of the output that it loads. A loan for reading is always `Direct`. A result for change that nothing in the program writes to as a whole is `Direct` too, and for a number that is the number alone.

`LoanFlow` does not know these callers. It lists the exported functions apart, and `layout/loan-forms` begins a key that varies at each of their inputs and results. External functions have the same rule in the other direction: the program gives them a base and a key.
