# Low-level design: from Program to the JavaScript tree

Covers `src/layout` and `src/emit`. The tree, the printer, the runtime files, the selection and the project are in [output.md](output.md). The input is `Program`, described in `spec/current/lld/00-core-and-program.md` of tsonic.

`layout` decides, once for the whole program, how values and loans are represented. `emit` translates one body after the other and asks `layout`. It decides nothing about ownership: every release comes from the verified facts.

## 1. Files

The frontend numbers all bodies and slots (`BodyList`, `SlotSpace`), lists the operations of a body as they are written (`written`), numbers its blocks (`Outline`) and finds what the exports need (`Reach`). They are in `@program`, because every target asks the same ([part 0](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/00-core-and-program.md), section 7).

| File | Owns | Excludes |
| --- | --- | --- |
| layout/shape | the JavaScript form of a closed type, and whether two forms can be told apart by `typeof` | |
| layout/union | which unions carry a tag, the tag of each arm | tests as code |
| layout/fixed | types whose objects never change after they are complete | |
| layout/release | types that have something to release, closures that own something | the order, which is in `Program` |
| layout/view | the names in an interface value: its fields, and for each interface the functions of its tables | the functions themselves |
| layout/memory | how many bytes a value takes in shared memory, and which types cannot be stored there | code |
| layout/thread | how the owners of a `Shared` are counted | whether a value may go to another thread, which the frontend decides |
| layout/place | the storage of a place, the type after each step, the type of a function or an interface value | expressions |
| layout/loan-edges | which edges of `LoanFlow` JavaScript follows, and the key and the slot of each loan that begins at a place | where loans go: `LoanFlow` of the frontend |
| layout/loan-forms | what follows from these edges: which nodes need an address, which keys reach them, which variable a closure assigns | |
| layout/key | what is known about a key: nothing, one constant, different ones | |
| layout/loan-place | what a slot of a body stands for: a loan that only names a place, a capture that is never assigned, a temporary | what an operation reads: `core/inputs` of the frontend |
| layout/loan | the answers: direct or address, the key, slots that are kept in an array, and the loans of each body that only name a place | |
| layout/layout | `Layout`, which holds the answers of the files above | |
| emit/source | the body that is translated: its rows, its number, nested temporaries, the answers of `layout` about its slots. Read only. | |
| emit/storage | for each slot the expression of its variable, its key and its array. These expressions can be used more than once. | |
| emit/regions | for each scope the operations that its `try` contains, and whether it is a `catch` or a `finally` | the statements |
| emit/levels | the blocks of `Outline` and the `try` blocks of `regions` as one tree | |
| emit/literal | which operations build an object as one literal | writing it |
| emit/plan | what is known about a body before it is written: the answers of `Outline`, `exits`, `regions` and `homes` | |
| emit/depth | whether the blocks of a body are nested too deep, with those of its closures | |
| emit/homes | for each slot the block and the operation where it is declared, and whether it is a constant | |
| emit/link | the binding for an instance, a constant, a runtime function, an external function or a helper in the current module, with the imports this needs, and which helpers still have to be added, which bindings are never assigned again, and the first limit that is exceeded | names, which the printer chooses; how a helper is written |
| emit/expression | short functions that add one expression to the tree, and the block that only gives one | |
| emit/frame | the state of one body: the binding of each slot, open expressions, the statements written so far | |
| emit/place | a place as an expression, or as base and key | |
| emit/result | gives the value of an operation to its slot: an open expression, a declaration, an assignment or a statement | |
| emit/transfer | `Move`, `Copy`, `Borrow`, `Write` | |
| emit/union | the test whether an arm is active, and `Widen` | |
| emit/compute | the operations that compute a value: their operands, the check, the result | how a number is computed |
| emit/number | arithmetic, comparison, conversion and their checks, and the smallest and the largest number of an integer type | places |
| emit/closed | the program, and the answers about its closed types | |
| emit/variable | for each operation or `try` the slots that are declared before it | where a slot belongs: `emit/homes` |
| emit/part | a complete block with the values that it ends with, and two of them as one test | |
| emit/handler | the `try` of a scope with its handler, and releases in place | which list applies |
| emit/build | objects, arrays, and which file builds the other values | |
| emit/closure | the expression for each capture, and the release of a closure | the body of the closure |
| emit/array | an array or a list from its elements, an array with the zero value of its type, the typed array of a number type | |
| emit/view | interface values, the names in their tables, and how a function gets the value inside | |
| emit/table | the constructor of the interface values of one class, with its table: the functions of the class and its release | how an interface value is made and read: that is `emit/view` |
| emit/call | calls, inputs, results, the operations of a resource | the operations of lists and texts |
| emit/list | the operations of a list ([values.md](values.md), section 1) | how a list is released |
| emit/parts | `Unpack` and `UnpackList`: the parts of a value in the variables of their slots | the scope of a pattern, defaults and releases: lowering writes them as operations |
| emit/slice | a slice of the whole and of a part ([values.md](values.md), section 2) | the place of an element: `emit/place` |
| emit/text | the operations of a text and of a position, and `Join` ([values.md](values.md), section 4) | |
| emit/map | the operations of a map and a set ([values.md](values.md), section 5) | |
| emit/pattern | patterns and matches ([values.md](values.md), section 10) | reading a pattern |
| emit/unknown | the operations of an `Unknown` ([values.md](values.md), section 7) | |
| emit/convert | a value on its way into a library or out of it ([libraries.md](libraries.md), section 8) | the call: `emit/library` |
| emit/control | `Choose`, `Loop`, `Protect`, `Leave` | |
| emit/releases | the lists of a body without the releases that do nothing: a number for each list, its first step, the rest, and whether one list is the end of another | when a list applies |
| emit/exits | the exits of each operation from the inner scope to the outer ones, and which of them can happen with the closed types | |
| emit/cases | the different lists of one region, and the number of each exit | statements |
| emit/flags | the variables of flags, and the assignments on their edges | |
| emit/release | releases as statements, the release function of a type | when a list applies |
| emit/tails | a whole list of releases as one statement, once for each list and what follows it | what one release does, and when a list applies |
| emit/scope | which list applies on each way out: the exits of an operation, the number, the `try` around a region | what one release does |
| emit/shared | the calls that make, copy, upgrade and give away an owner | how they are counted |
| emit/suspend | the function around a body that can wait, `Start`, `Await`, `Yield` | what is released when it is closed: that is `emit/scope` |
| emit/closing | which handlers an error passes while the body is closed, and the variable for it | |
| emit/constant | constants as expressions, and constants of a module | |
| emit/memory | the functions that load and store a type in shared memory | the lock, which is in the runtime |
| emit/library | the function of a module for a function of a library: conversions, the call, the error ([values.md](values.md), section 7) | which link a function has |
| emit/helper | functions for one type: copy and release. It also writes everything that `link` was asked for: these functions, those of `memory` and `library`, tables and shared constants. | |
| emit/body | one body: operations in order, and the operations with blocks | |
| emit/module | the tree of one output module: its functions, constants and exports, and the runtime files that it uses | file names and link names |

`layout` imports `Program` and nothing from `emit`. In `emit`, `body` knows the other files, and they know `frame`, `place` and `link`.

## 2. Values

| Type | JavaScript |
| --- | --- |
| integers up to 32 bits, floats, an index | number |
| `int64`, `uint64` | bigint |
| boolean, text | the same |
| absence | `null` |
| class | an object literal with the written field names, always all fields and in the same order |
| record type | the same, with the fields in the order of the type. Both are an `ObjectShape` in layout/shape. |
| handle of a library | the object of the library itself ([values.md](values.md), section 7) |
| array of `uint8` | `Uint8Array` |
| other array | array |
| list of `uint8` | an object `{ data, count }` of the runtime |
| other list | array |
| map, set | a `Map` from the key to `{ key, value }`, a `Set` ([values.md](values.md), section 5) |
| pattern, match | a `RegExp`, the array that `exec` gives ([values.md](values.md), section 10) |
| position in a text | an object `{ text, at }` of the runtime, which never changes |
| function | function. If the closure owns something that has to be released, it has a property `release`. |
| interface | an object with the field `value`, made by a constructor. There is one constructor for each class and interface. Its prototype is the **table**, with a function for each member and `release`, which is a function or `null`. |
| `Shared`, `Weak`, `Atomic`, `Mutex`, guard, task | the objects of the runtime files |
| sequence | a generator object |
| async sequence | an object of the runtime ([values.md](values.md), section 8) |

`void 0` is never a value of the language. It marks storage that is empty.

An object with a constructor is the ordinary form of JavaScript, and Node recognises the class of a value by it. So a call that sees a few classes can still be compiled into their functions. Two other forms have the same meaning and were measured as slower in Node 26.13.1: a literal with `__proto__` takes about ten times as long to create, and a table in a field makes a call that sees two to four classes two to four times slower. With eight classes at one call Node looks the function up each time. Such a call takes about 1.2 times as long as with handwritten classes, and there a table in a field would be faster, by a factor of 2.5. There is one form for all values, and it is the one that is fast for few classes.

**Unions.** The arms are told apart by `null` and `typeof` if every arm has a different form. Otherwise the union is `{ tag, value }`, and absence stays `null`. The tag is a small number that belongs to the arm type in the whole program, so a value that goes from one tagged union into another keeps its object. `Widen` gives a value the form of another type. It can start from one arm, from a union with fewer arms, from a union with more arms of which some are excluded by a test, and from a loan for reading, which is the value. If only the result has a tag, the arm is found first and its tag is added; an arm that the result does not have cannot be there and is not tested. If only the source has a tag, the result is `value.value`. If both have absence, it is `value !== null ? value.value : null`. If both have a tag, or neither, nothing is written. Taking an arm out of a tagged union reads `value`. Absence is `null` in both forms. In an instance of a generic function an arm can be a union itself: for `T | B` with `T = A | C` the arm has a tag as well and is the object of the whole union, and with `T = A | null` it is `value !== null ? value.value : null`. No loan for change can start at an arm that is a type parameter.

**Types that nothing uses.** The type table of a program also has types of definitions that no function reaches: open types, and classes without a layout. Tables with one row for each type are filled once, in the order of the types, and skip them. They are never an error, and they add nothing to the output. Only the numbers of the tags can change with them.

**Copy.** Three cases, by the closed type:
1. Numbers, text and other values without parts that change: the value itself.
2. A class whose objects never change: the same object. `layout/fixed` finds these types by looking at every operation of the program: no `Write` and no `Borrow` for change goes through a field or an element of the type once an object is complete, no `Compare` asks for the identity of two of them, and code outside the program cannot change one. A write through a loan or a capture counts, because it begins with a `Borrow` of the place. The parts must be such values as well. An object of a temporary is complete at its `Complete`. The object of a constructor, `body.result`, is under construction in the whole body, because a finalizer can still write a field after a `return`. If the constructor hands out the object as a whole, by a copy or a loan, a write of a field in this body counts as a change.
   Outside code sees a type that is part of the signature of an external function or of an export, also inside another type there. If an interface is part of it, so are the classes behind the interface and the types of its members. It may change only what the declared types let it change. So a type that it sees is changeable if it is a class with a field that is not `readonly` (`Field.frozen`), an array or a list, whose elements can always be assigned, or a resource. A type that contains a changeable one by value is changeable too, also through a `readonly` field, a union or a type argument, because somebody else can have the inner object. A class with only `readonly` fields down to the last one is shared with outside code. This holds in both directions: for an argument or a result that outside code keeps, and for an object that it has made and that the program keeps. That two values are the same object can be observed only outside.
3. Everything else: a function for the type that builds a new object, or `.slice()` for an array of values of case 1 or 2. For `Shared` the function counts one more owner.

A copy that a call gets for a reading input is not made if it is spare (`Facts.spare`): nothing changes the place before the call is over, so the call gets the object itself in case 3 as well.

`emit/helper` decides the case. The function for a type is `copy` of its fields in a new object literal, or a test of the arms that need one. The elements of an array that need a function are copied with `.map(copy)`. A list has no copy. A field that holds a loan for reading keeps it. A `Weak` is the same object, because nobody counts it.

A union can have an arm without a copy, for example a class with a list, and the program can still copy it where a test has excluded this arm. The core operation has the type of the whole union. So the function for the union has a test for such an arm that calls `uncopied`, which throws: it never gives the object itself back. Whether a type has a copy is `copies` of `Program`, by the rule of the check. `layout/fixed` only says how the copy is made: an object that never changes can stay the same. A loan for reading in a field stays the same loan in the copy. The other functions for types have no such arms: every type can be released, and `memory` has only types that a worker can use.

**Test of an arm.** The arms of a generic union can have become one type. Then the place has no arm to test, and the answer is written as `true` or `false`: whether the operation names that type. A test can also name no arm at all, because none of the wanted types is left in the instance. Then the answer is `false`, for a union as well. A value that was computed only for a test with a known answer is still computed. Otherwise the place is a union. In a tagged union it is `value.tag === 3`, with `value !== null` before it if the union has absence. In an untagged union it is a comparison with `null` or a `typeof`. If absence is the only other arm, `value !== null` is enough. `Widen` of an untagged union into a tagged one tests its arms and adds the tag of the active one.

**Constants.** A `StaticConstant` belongs to a template and never reaches this compiler. If one is there, the program is broken and the compiler stops with an error. A function is used by its binding. A number, a text and a union without a tag that holds one of these are written in place. An object, an array or a union with a tag is one constant of the module in cases 1 and 2, with the wanted name `constant`; objects inside it are written inside its literal. In case 3 every use builds a new object. A constant of the source is always one constant of its own module, and its value is written in its declaration. A filled array is written as in `ArrayFill`; if some elements differ, `change` of the runtime sets them, as in `change(new Uint8Array(1000), [5, 9], [1, 2])`.

**Arrays and lists.** From elements: `[a, b]`, for `uint8` `new Uint8Array([a, b])`. With the zero value: `new Uint8Array(4)`, `new Array(4).fill(0)`, and `0n`, `false` or `null` for 64 bits, a boolean or a type with absence. An array of arrays gets a new array for each element: `new Array(3).fill(null).map(() => new Array(2).fill(0))`. No other type has a zero value. A list is changed by its operations and not only through a place, so `layout/fixed` counts a call of an operation that takes the list for change like a `Write`. The forms and the operations are in [values.md](values.md).

**Interface values.** The names in a table are those of the functions of the first class in `Program` that is seen through the interface. `release`, `value`, `key`, or a name that the interface has twice, gets a number: `draw_1`. A call finds the function by the same name:

    function Circle_view(value) { this.value = value; }
    Circle_view.prototype = { draw: draw, release: close };

    const shape = new Circle_view(circle);
    shape.draw(shape.value, 3);

`value` is the object of the class. There is one exception: if a function behind the interface replaces its receiver as a whole, it needs an address. Then `value` is the base in every value of this interface, and the key is a second field `key`, unless the loan graph knows it. A value that is not a loan for change is put into an array with one element and has the key 0. The object is then `shape.value[shape.key]`.

**Shared memory.** The value of a `Mutex` is stored without gaps, little endian: numbers in their width, a boolean in 1 byte, an index in 4, the fields of a class and the elements of an array one after the other. A union has the position of its arm in 1 byte (2 for more than 256 arms, 4 for more than 65536), then the arm; its size is that of the largest arm. For each type with parts there are two functions, `load(view, offset)` and `store(view, offset, value)`. A type that does not have a fixed size is refused before anything is emitted (see `locks` in [output.md](output.md)).

**Owners of a `Shared`.** `layout/thread` selects one of three ways for each type inside a `Shared` or a `Weak`:

| Way | When | Output |
| --- | --- | --- |
| simple | the output is for the main thread | a number: `share(value)` |
| across | the output is for a worker, and a copy of the value in another thread cannot be told apart from the value | a count in shared memory: `shareAcross(value)` |
| local | the output is for a worker, and the value has to stay in its thread | a number, and the handle cannot be posted: `keepLocal(share(value))` |

These have to stay: functions, interface values, tasks, sequences, guards, errors, objects of a `@reference` class, objects with a loan in a field, and everything that contains one of them. An `Atomic` and a `Mutex` have their state in shared memory, so a copy of the object is the same one.

## 3. Loans

A loan for reading is the value. Nobody can change the original while the loan lives, so it makes no difference whether a number is copied.

A loan for change is one of two:
- **Direct**: the object itself. It is enough if only fields or elements of the referent are written.
- **Address**: two values, a base and a key, so that `base[key]` is the storage. It is needed if the referent can be replaced as a whole.

    function advance(pixel) { pixel.red = pixel.red + 1 | 0; }        // direct
    function raise(base, key) { base[key] = base[key] + 1 | 0; }      // address
    raise(pixel, "red");

**What the frontend answers.** `LoanFlow` ([part 0](https://github.com/tsoniclang/tsonic/blob/main/spec/current/lld/00-core-and-program.md) of the compiler, section 7) has a node for everything that is lent or that holds a loan, an edge from each loan to what comes from it, and for each node whether something replaces everything that the loan refers to. All functions that are used as a value of one function type share the nodes of that type, and all implementations of an interface member share its nodes. `layout` has no scan of the operations for this. It adds only what is a fact of JavaScript:

| Question | Where | Why it is not in the frontend |
| --- | --- | --- |
| Which edges pass an address on? | `layout/loan-edges` | A loan for reading is a value, and the arm of a union with a tag has a storage of its own. Both follow from the forms of this target. |
| What is the key? | `layout/loan-edges`, `layout/loan-forms` | A key is the name of a property. |
| Which loan only names a place? Which variable does a closure assign? | `layout/loan-place`, `layout/loan-forms` | It says that no variable and no address is written, because the output repeats the place. |
| Which inputs get a key from outside? | `layout/loan-forms` | A caller in JavaScript passes a base and a key. |

**The edges that count.** `layout/loan-edges` stops an edge if

- one of its nodes is a slot or a field with a loan for reading, or a value while it is released. The first is the value, and for the second `emit/release` puts the object into an array if the hook needs an address.
- it lends a part of a list, an array or a slice. The part is an object of its own, and nothing replaces what a loan of it refers to.
- it lends a place that has a storage of its own after the last loan on the way to it (table "Where a place is" below). Then the new loan has another base and another key. Only the referent of a loan, absence, and an arm without a storage of its own leave the loan as it is.

**Address.** A node needs an address if

- the frontend says that everything it refers to is replaced through it, or
- an edge that counts leads from it to a node that needs one, or
- it belongs to a function without a body. A native file always gets a base and a key, and a library has no such loans.

A function that a caller outside the program can use passes the key as well if it has an address, whatever its callers inside do. The rule for these callers is in [values.md](values.md), section 11.

This is computed backward along the edges until nothing changes. So a function gets an address only if it, or something it calls, replaces the value.

**Keys.** If all loans that reach a node have the same constant key, the key is not passed. This is computed forward along the edges that count: no key yet, one constant, or different ones. A key begins where a loan of a place with a storage of its own begins. Typical is `"value"` or one field name.

An interface value is a node of its own, one for each interface, because the function gets the loan inside the value and not a loan of the value. The node passes its loan on to the receivers of the functions. A call through an interface therefore makes no edge from its first input. If a value of the interface has the object itself (`owned` of `LoanFlow`) or a loan for reading, the key `0` reaches the node: such a value is put into an array if the functions need an address.

**Passing a loan on.** The storage that takes a loan can need less than the one that gives it. The three cases are the same for a store, a move, an input and a result:

| Taken by | From an address |
| --- | --- |
| a loan that is direct | `base[key]` |
| an address with a known key | the base |
| an address with a passed key | the base and the key, as a literal if the giver knows it |

A direct loan never goes into an address, because then its own node would need one.

**Where a place is.**

| End of the place | Base | Key |
| --- | --- | --- |
| field | object | name |
| element | array, or `data` of a list of `uint8` | index |
| arm of a tagged union | the union object | `"value"` |
| absence, arm of an untagged union, arm that is a tagged union itself | as the place before it | |
| value in a `Shared` or a guard | the runtime object | `"value"` |
| referent of a loan with an address | its base | its key |
| slot | an array with one element that holds the slot | `0` |

A slot is kept in such an array only if a loan with an address starts at the slot itself and does not only go into a closure. A closure uses the variable of the function around it.

A loan with an address in a field takes two fields. The second has the name of the field with `_key`, and a number if a written field has that name. A result with an address returns the base and puts the key into element 0 of an array that is passed as the last input, the convention external functions have already. The caller creates one such array per activation, `const keys = []` at the beginning of the body, and reads it directly after the call: `find(row, keys)[keys[0]]`.

**A loan that only names a place.** The frontend borrows the place of `row[next()] += 2` once, because its base and its index are computed once. It reads and writes through this loan. Such a loan is never a value, so it needs no address and no variable. It stands for the place, like a loan for a closure (section 4):

    i += 1;                 // i = i + 1 | 0;
    row[next()] += 2;       // const $1 = next(); row[$1] = row[$1] + 2 | 0;

`layout/loan-place` finds these loans: temporaries that one `Borrow` for change writes, that no operation takes, and from which no operation makes another loan for change. The first input of `replace value` counts as not taken (`BuiltIn.replaces()`): the call is a write of the whole place, for the forms and for `emit/homes`. No other access can change such a place, or the path to it, while the loan lives (LLD 00, section 3 of the compiler). So nothing in it needs a constant, except the temporaries that hold an index or the beginning of the path.

For the forms such a loan passes on what it needs without needing it: if the whole referent is written through it, the loan that its place goes through needs an address. A variable whose loan it is needs none and is not kept in an array. For `emit/homes`, a write of the whole place of such a loan is a write of the variable, and each use of the loan mentions the variables in its place.

**Calls.** The function comes first, then the inputs in their order. A loan with a passed key is two inputs.

| Target | Output |
| --- | --- |
| instance, function without a body | the binding from `emit/link` |
| function value | the value |
| position of an interface | `shape.draw(shape.value, …)`. The interface value is used twice, so it gets a name first. |
| create `Shared`, `Atomic`, `Mutex` | `share(value)`, `createAtomic(Int32Array, value)`, `createMutex(size, store, value)` |
| create `Error` | `new Error(text)` |
| `weaken`, `upgrade` | the same object, `upgrade(handle)` |
| `load`, `store` | `Atomics.load(cell, 0)`, with `!== 0` for a boolean; `Atomics.store(cell, 0, value)` |
| `lock` | `lock(mutex, load, "Lock", site, start, end)` |
| `replace value` | the place itself: `const old = this.count; this.count = 0;`, or only the assignment if nobody uses the result. Behind a loan with an address the place is `x[x_key]`, as for a `Write`. |
| `message` of an error | `error.message` |
| of a list or a text | [values.md](values.md), sections 1 and 4 |

If the function returns a loan with a passed key, it gets the array for the key also if the result is not used.

## 4. Closures

An arrow is emitted where it is built and uses the variables around it. There is no environment object.

| Capture | In the closure |
| --- | --- |
| loan of a place | the place itself. A base or an index that could be assigned later is put into a constant first. |
| copy of a value that neither side changes | the original variable |
| other copy, or a moved value | a variable of its own beside the closure. In a loop every round has its own. |

`emit/body` writes the body of the closure with a frame of its own in the same module. `emit/closure` puts the expression for each capture into the storage of that frame.

**A loan.** Core puts it into a temporary first, and the closure takes the temporary. A constant with the value of the place would be wrong, because the closure can assign the place. So this temporary gets no variable. The operation that makes the loan writes only the constants that the place needs, and the storage of the temporary is the place:

    const $1 = position;
    const clear = () => { row[$1] = 0; };

- The loan of a whole variable is the variable, also if it is a `let`. Nobody else can assign it while the closure lives.
- In a closure inside a closure, the loan of a captured place is the same place again.
- A loan that is passed to a function which needs an address has a base and a key in the closure as well. A key that is not known is put into a constant.
- A temporary that is the root of the place, or an index in it, has a variable, because the closure needs it later.

**An assignment in a closure.** If the closure replaces a whole variable of the function around it, the variable is a `let`. `Loans.replaced` tells this for each captured loan, also through closures inside the closure. For `emit/homes` it is one more write of the slot.

**A value.** The expression of the copy or of the moved place is the variable itself if the variable is never assigned again and the copy is the value (cases 1 and 2 of section 2). Then the closure uses this variable. Every other value gets a constant before the closure. It is a `let` if the closure assigns it, and an array with one element if the closure needs its address.

**Calls of a function value.** The callee is a loan of the place that has the function, or a temporary with a computed function (LLD 06, section 7 of the compiler). It is evaluated before the inputs. The frontend guarantees that nothing changes the place before the call, so the loan is written as the place: `k(next())`. If the loan has an address, the function is read from it: `it[key](next())`. The backend does not use which function is known to be called (`ValueTarget.known`). `k(x)` is as short as a direct call, and all functions of one type take their inputs in the same form.

**Release.** A closure that owns something with a release gets the function `release`, which releases the captures, the last one first:

    const send = () => { … };
    send.release = () => { close(second); close(first); };

If a release can throw, the others are in a `finally` (section 6). `layout/release` knows for each function type whether any closure in the program has the function. If not, values of this type have nothing to release. A function of the program that is used as a value has no `release`, so `emit/release` tests for it.

## 5. Expressions and statements

`emit/body` goes over the operations once, in order. It keeps a list of **open expressions**: the results of nested temporaries (`Nesting` in Program) that no operation has used yet.

- An operation with a nested result adds an expression to the list. Its own nested inputs are the last entries, and it takes them from there.
- An operation takes as many entries as it has nested inputs and reads them from left to right. A nested loan with a key that is passed has two entries, the base and the key.
- If an operation needs the object of a nested input twice, all entries get a name before it takes them.
- An operation that becomes a statement first gives a name to every open expression, in order. So everything runs in the order of the operations. An open expression that is a constant or a variable that nobody assigns again stays open.

An operation has no output either if the frontend says that nobody uses what it computes (`spares` in `Nesting`): a test of which an instance knows the answer, and what only this test reads. `emit/homes` does not count such an operation as a use, and `emit/body` passes over it. The check of an index before it is an operation of its own and stays.

An operation that control cannot reach has no output: `emit/body` ends a block after the first operation that does not complete, and drops the open expressions, which are names and constants. In `return two(1, stop())` with `stop(): never` the output is `stop();`. If the operation is itself an open expression, as in `return 1 / 0`, the operations that use it are written. A side of a branch that does not complete can be without a value.

There is no recursion over expressions. The printer does recurse, so an expression that has more than 100 others inside each other gets a name. A chain of any length works. An arrow counts as the highest expression in its body, and has it inside. So expressions around closures in closures do not add up either.

| Case | Output |
| --- | --- |
| result nested | part of a larger expression |
| result not nested, written once | `const name = …` |
| slot written several times, first where it is declared | `let name = …` |
| slot written first in an inner block | `let name` before the operation that contains the first write |
| result not used | `…;` |

**Blocks.** `emit/body` calls itself for a block inside an operation; the depth is limited (section 9). The files `control`, `scope` and `suspend` get blocks that are complete and put them together, so they do not know `body`. Each block has its own statements and its own open expressions. A statement in it gives names only to the open expressions of that block. Those of the block around it get their names before the operation that contains the block, if it becomes a statement.

**Held places.** The output has nothing for `Pin` and `Unpin`, and no variable for the slot of a pin. They tell the frontend that a place stays the same while an index or a value is evaluated. So the place can be computed at the end:

| Core | Output |
| --- | --- |
| `pin = Pin(s)`, a value, `Unpin(pin)`, `Write(s.red, value)` | `s.red = value;` |

**Branches.** The two blocks of a `Choose` are translated first, each into a list of its own. Open expressions from before the `Choose` stay open meanwhile.

- If the result is nested and neither block has a statement, the values become `test ? a : b`, `test && b` or `test || b`.
- Otherwise the open expressions get their names, then comes an `if`. A nested result gets a `let` before it, and each block ends with an assignment.

**Loops.** `Loop` is a `for (;;)`.

- The step is translated before the body. If it has only expressions, it goes into the head. If it needs a statement, the body gets a label, `ContinueExit` is a `break` of that label, and the step follows the body.
- If the body begins with an `if` that does nothing but leave this loop, its test moves into the head, also if the body has a label.
- `break` and `continue` name a label only if another loop is in between.

**Steps of a sequence.** `Advance` asks for the next item and has a block for the end:

    const next = numbers.next();
    if (next.done) break;
    const item = next.value;

It is written like an operation that can fail: the numbers and flags of its `failed` edge come before the call and are taken back after it. The block follows inside the `if`, with the flags of the edge `ended`. It always leaves, so the numbers of the regions are afterwards those from before it. The result is never an open expression.

**Returns.** A body can have several result slots (LLD 08, section 4 of the compiler), and a `ReturnExit` names one. If every write of a result slot is followed by the `Leave`, the value is written in the `return`, and the slot has no variable. If a release comes in between, the value gets a name first. The object of a constructor that is one literal ends at the `Leave`, so it is written in the `return` too.

The construction of an object ends with its `Complete`, or for the object of a constructor with a `Leave` that returns. `Begin`, the writes to its fields and the end become one object literal if
- the object has a field, and every field is written once, in the order of the class;
- these operations are all in one block in the sense of the next section, also if they are in different scopes, and no `try` ends between a write and the end;
- nothing else mentions the object before the end: no operation reads it, and no release that does something needs one of its fields;
- the end is not a `Leave` in a `Protect` with a finalizer, which could still write a field.

If two objects are built at the same time and their operations are mixed, only one becomes a literal, because the open expressions are a stack. `emit/literal` finds these operations. Then `Begin` writes nothing. A `Write` adds its value to the open expressions, for a loan with a passed key also the key. So the values are computed in the order of the operations, and a statement in between gives them names. The end takes as many open expressions as the class has fields and keys, and gives the literal to the slot. For `emit/homes`, the end is the operation that writes the slot.

Otherwise the object starts with all fields as `void 0`, and gets them one by one. Both have the same shape for the engine. A field for a key follows the field of its base.

**Where a slot is declared.** `emit/homes` decides it before the first statement is written.

- Every operation belongs to a block. Both sides of a `Choose`, body and step of a loop, and each part of a `Protect` are blocks. The body of a scope belongs to the block around it, because a scope adds no braces: the frontend makes one for every full expression, and a value of it is often used after it. Only the operations that the `try` of a scope contains are a block, inside the one of the scope. `emit/levels` computes this.
- A slot is mentioned where an operation reads or writes it, and where a release needs it. A release on a normal way out is at the operation that leaves. A release in a `catch` or `finally` is outside the `try`.
- The slot is declared in the innermost block that contains all its mentions, before the first operation there that contains one.
- It is a `const` if it is written once and that operation is where it is declared. If it is written more often and the first write is where it is declared, it is a `let` with that value. Otherwise it is a `let` without a value. A slot that is kept in an array is a `const` that holds the array.
- A slot that is never read gets no variable. Its operation becomes a statement. A read of a place of the program does nothing by itself, so it is left out. The fields of a library are read with functions of their own, and those stay.
- A pattern first gives each part to a slot without a name, and then a declaration takes it from there. So does the head of a loop. If such a slot is written once, its only use is the copy or the move for the first write (for a loan for reading, a copy of what it refers to, if the loan is that value itself) of a named slot in the same block, and the name is declared there, the slot gets no variable. The operation that would write it gives the value to the name directly: `const a = v.a;`. Nothing in between can see the name. A part with a default, or one that a release needs before it has its name, keeps its own variable.
- An input is a parameter. The last inputs are left out if they have no name and the body neither uses nor releases them: the caller gives them, and nothing reads them. With a place for a returned key all are written. The error of a handler is the binding of the `catch`. A slot whose value every write passes directly to a return needs no variable.
- A loan with a key that is passed has two variables with the same declaration.

A scope or a `Choose` without a `try` or `if` adds no braces, so its declarations are in the block around it. The printer keeps the names apart.

A check needs its value twice, so the value gets a name:

    const sum = a + b;
    if (sum !== (sum | 0)) overflow("Add", site, 120, 125);

**Arithmetic**

| Type | Wrapping | Checked |
| --- | --- | --- |
| 8 to 32 bits | `a + b \| 0`, `>>> 0`, shifts for narrow types, `Math.imul` | the result is compared with its wrapped value. This is right for a product of 32 bits too: a product that is rounded is at least 2^53, and no wrapped value is that large. |
| 64 bits | `BigInt.asIntN(64, …)`, `BigInt.asUintN(64, …)` | the exact result is compared with its wrapped value |
| `float32` | `Math.fround(…)` for each operation | |
| `float64` | plain | |

A conversion from a float to an integer up to 32 bits uses the same comparison, which also finds NaN and the infinities. For 64 bits the truncated number is compared with the limits of the type.

`Arithmetic`, `Unary`, `Convert` and `Bound` say with `fails` whether they can fail (LLD 08, section 2 of the compiler). If they cannot, there is no test, and the exact result needs no comparison. Nothing is written for such a `Bound`. If they can, a part of the test can still be needless: a divisor that is a constant other than zero, or a count that is a constant and smaller than the width. `-0` never leaves an integer operation.

**A field that several members have.** A `SharedStep` is `x.age`. If the union has tags it is `x.value.age`: a member with a field is never absence, so its object is always in `value`. A loan of the field has this object as its base and the name as its key, as for a `FieldStep`. A write or a loan for change marks every member of the step as changed, because each of them can be the object ([section 2](#2-values), fixed types).

**A value that is taken apart.** The operation owns the value, and each part gets a variable. A part that nothing reads is left out.

| | Output |
| --- | --- |
| `Unpack` | `const one = make(); const a = one.a; const b = one.b;`. With a single part that is read, `const a = make().a;`. |
| a name of an array | `xs[1]` |
| a name of a list | `xs[1] ?? null`. A list of `Unknown` uses `foundUnknown`, as `pop` does. |
| a name of a list of bytes | `1 < xs.count ? xs.data[1] : null`, because there can be old bytes behind `count` |
| the count | `xs.length` or `xs.count`, before anything is taken out |
| the rest | `xs.splice(0, 2);` and then `xs` itself. For bytes `dropBytes(xs, 2)`. |
| elements in gaps, beside a rest | `gaps(xs, [1])`, before the rest is made |
| elements without a name, and no rest | `leaveOut(xs, [0, 2])` |

- The rest keeps the storage of the list, so its elements are not copied. V8 moves the start of a long array and not its elements.
- **A type whose objects never change** can have several owners for one object ([section 2](#2-values)). Then the rest is `xs.slice(2)`, and the object stays as it is. The parts of such an object are of such types too, so they need no copy. `leaveOut` never meets such an object: its elements have something to release, so they have one owner.
- The rest of a `Uint8Array` is a list in memory of its own: `makeBytes(xs.slice(2))`.

**`Split`** gives two slices of the same storage ([values.md](values.md), section 2). Nothing is copied. The position is checked as that of a slice, with "Split" as the operation of the error, and not at all if the frontend has proved it. A half that nothing reads is not made. The loan can have an address, and the value behind it is read after the position was computed. If the halves can change, the type of the source counts as changed, as for a part ([section 2](#2-values), fixed types).

## 6. Releases

A release that is plain is skipped: the garbage collector does it. What remains is a table: for each scope, the releases on each edge out of it. The root scope has no `Scope` operation. Its body is the root block, and it is written like every other scope: it owns the inputs.

**Lists.** A list of the core is its first release and the list after it, and lists share their ends. `emit/releases` gives a number to each list without the releases that do nothing. Equal lists have one number, and the rest of a list has a smaller number. So a question about all lists is answered in one pass over the numbers, and a question about one list in one step: whether it is empty, whether one of its releases can throw, whether another list is its end.

**Lists that several exits have.** What a release writes depends on the step and on the variables of the body, and not on the exit. So `emit/tails` writes each list once, as a `Tail` of the tree: the first release and the `Tail` of the rest. An exit out of several scopes has the list of the inner scope and then the one of the next scope. The key is therefore the number of the list and the row that comes after it. For N owners and N exits the tree gets N rows for the releases, and not one row for each release of each exit. The release before a write is not in it, because it treats the flags in another way, and neither are the groups of a handler that tests a number.

**The root scope** has no operation in the core. Its body is the root block, and `Outline` gives this block the mark of the root scope. From there it is treated like any other scope: its owned inputs, locals and temporaries are released on the edges out of it, and it can have a `try`. The last `return;` of a function without a result is not written, because the function ends there anyway.

**Normal ways out.** At the end of the scope and before a `Leave`, the releases are written in place. A returned value that is not constant gets a name first.

**Failures.** The operations with something to release if they fail are put into one `try`. It starts at the first such operation and ends with the last one, so `const` declarations and the last call often stay outside:

    const input = open(path);
    let size;
    try {
        size = measure(input);
    } catch (error) {
        close(input);
        throw error;
    }
    return combine(input, size);

If the operations in the `try` have different lists, a variable remembers which one applies. It is a number that is assigned before an operation whose list differs from the one before. After a join, and at the beginning of a loop, the number is known only if it is the same on every way; otherwise it is assigned again. The lists are merged into one sequence, and each release is tested against the number:

    } catch (error) {
        if (state > 0) close(second);
        close(first);
        throw error;
    }

Such a sequence exists if every list is the end of the next longer one. Otherwise the handler has one branch for each list.

**`finally` instead of `catch`.** Used in three cases, and then it covers the normal ways out too:
1. all edges out of the scope have the same list, which gives the shortest code;
2. the body can be closed while it is suspended. Closing runs `finally` but no `catch`. After a failure of the suspended operation the scope releases the same (LLD 00, section 5 of the compiler), so one number is enough for both;
3. a `Leave` crosses a written `finally` inside the scope. Its releases have to run after that.

Measured with two owners, a normal run: `finally` in two levels 6.1 ns, one `catch` with a number 7.1 ns, one `finally` with a number 8.2 ns, one `finally` that tests the variables 10.1 ns, no protection 7.5 ns. The differences are close to the noise. One block with a number has the smallest code and is correct in every case, so there is no second form.

**Which form an edge needs.**
- A `throw` is a failure. Its releases are in the handler and not before the statement, because the handler would catch the error and release again.
- A `finally` reaches to the end of its scope. After it the owners would be gone, but the operations that follow can still use them.
- If a `return`, `break` or `continue` goes through the `finally` of an inner scope, the scopes around it release in a `finally` as well. In place they would release before the inner one.
- If a release in place can throw and is inside the `try` of the same scope, the number is set to the empty list before it.
- If a `Leave` goes out of a written `try` that has a handler, and one of the releases there can throw, the scopes outside of this `try` release in a `finally`. In place, the handler would catch an error of a scope that is outside of it, or it would run after the outer owners are gone.
- `clear` and `resize` of a list release elements when the rest of the operation is done. If that can throw, the operation has an edge `released` in its own scope, like a `Write` with a previous value. Its numbers are set before the call.
- The core gives an operation a `released` edge if a release after it can fail. For the scopes around, it is a failure like any other, and their numbers are set before that release. If the closed types have nothing to close there, the edge is left out.

**A return whose releases fail.** Nobody gets the result then, so a scope has one more exit, `(return, released)`, which releases only the result (LLD 00, section 5 of the compiler). If the error leaves the function, this is the root scope, and the exit comes after the list of the `left` edge, also if the release that failed belongs to an inner scope. If the error stops at a written `try`, it is the scope of the body of this `try`, or of its handler, and the result is released before the handler or the finalizer begins. The emitter does the same for both:
- If the root releases in place, the `left` lists of all scopes are one sequence before the `return`, in which each release runs even if one before it has failed. The `try` of the root contains the `return`, and before the sequence its number is set to the case of the result.
- If the root has a `finally`, one number stands for both lists of the return. The `finally` releases the first list. A handler around this `try` releases the second one, because an error can only come out of the `finally` after its list:

      try {
          try {
              state = 1;
              return result;
          } finally {
              try { if (state > 0) close(task); }     // can throw
              finally { close(file); }
          }
      } catch (error) {
          if (state === 1) drop(result);
          throw error;
      }

**Values across the `try`.** Open expressions get their names before the `try`. A value that is computed inside and used after it gets a `let` before the `try` and an assignment at its end.

**The number.** Each operation in the region needs a case: the list for `finally` and the list for `catch`. Equal cases have one number, the shorter list the smaller one. An operation that cannot leave the scope needs no case, so it leaves the number alone. A loop, and a written `try`, forget the number only if an operation inside gives the variable another one. That is not only an operation with a case of its own. A `return` whose list is written in place sets the number of the empty list before it, because the `try` of the same scope would catch an error of the list. That error can lead to a handler or a finalizer inside of the scope, and there the variable has this number. `Numbers.at` is the one answer for both: the number of the variable at an exit. The start of a handler, a finalizer or a round asks it, and so does the end of a finalizer for the number that it gives back. `Numbers.placed` says beside it whether the list of the exit is written in place.

    try {                                  // the `try` of the scope around, with `state`
        try { …; state = 0; t.close(); return first; }
        catch { …; state = 1; next.close(); return second; }     // `state = 1` is needed: it can be 0 here
    } catch (error) { if (state > 0) release(second); throw error; }

**The number after a written finalizer.** A return or an error that waits for a finalizer still has its number when the finalizer ends, and the scopes around it release by this number. An operation in the finalizer can set another one:

    const x = open(1);
    try { const y = open(2); }        // an error waits with the list x
    finally { step(); close(move(x)); more(); }   // `more()` can fail when nothing is left

So a finalizer that contains an exit of the scope gives the number back at its end. If all edges that wait (`OperationFacts.continuations`) have the same number, this is an assignment of the constant. Otherwise the variable is saved at the beginning of the finalizer.

**A release that can throw.** Closing a task or a sequence can throw: a written `finally` in it can, and so can a task that the platform supplies. A hook can throw if it closes such a value itself: `fails` of its body says so. `layout/release` marks the types that contain one of these. If such a release is not the last of its list, the rest is in a `finally`, in lists and in type functions:

    try { task.close(); } finally { close(file); }

The error of a close is passed on, and a written handler catches it like any other error. It replaces an error that was on its way. A hook that has thrown does not run again: an operation that replaces or removes a value leaves the place without the old one, as described below. Every other release cannot throw and is written without protection.

**A move** is the value of the place. Nothing is written into the place, because the facts say which owners are left. A `Move`, `Copy` or `Write` of a storage that holds a loan with a key moves both values.

**A store.** The new value is computed first, then the previous one is released, and then the new one is stored. If the computation fails, the old value is still there. If the release can throw, the store is in a `finally`, because after an error the place holds the new value.

**Conditions inside a list.** `ByFlag` and `Either` use a boolean variable that is assigned on the edges of the flag. An assignment on the edge of a failure is made before the operation. After it the variable gets back the value it had, from a constant. The variable of a flag is declared with its start value where the scope of the flag begins, before the `try` of this scope. In the body of a loop this happens in each round, so a flag never keeps the value of the round before. The flags of the root scope are declared at the beginning of the function.

If the release of an exit depends on a flag, it clears the flag, because the flag can be read again: a `break` in a finalizer abandons a result, and a later `return` stores another one. The assignment is left out if the exit belongs to the scope of the flag, because nothing reads the flag afterwards. The release before a write does not clear the flag; the edge of the write sets it.

    if (flag) { flag = false; close(result); }

A change with `unless` becomes `pair = other ? pair : true`, or `false` for one that clears. It uses the value that `other` had before the operation, so on one edge the changes with `unless` are written before the plain ones.

**Written `try`.** `Protect` becomes `try`, `catch` and `finally`. The body, the handler and the finalizer are one scope each. With a finalizer the `Protect` is alone in a scope of its own (LLD 08, section 4 of the compiler). These scopes add no braces. An error owns nothing, so neither the slot of the handler nor the slot of the waiting error is ever released, and the second one has no variable. JavaScript keeps a waiting return or error while `finally` runs. If the finalizer leaves by itself, the exits contain the release of the waiting value. Then the result or the error is kept in a variable.

**A type.** `cleanup(type)` becomes a function: the hook, then the parts in the given order. It exists once per module that needs it. A release that has only a hook is a direct call of the hook. If the hook takes an address, because something below it can replace the whole object, the function puts the object into an array of one element, and the parts are those of the object that is in it after the hook.

| Type | Release |
| --- | --- |
| class | the hook, then the fields |
| array, list | the elements, the last one first, each taken out before its release: `while (value.length !== 0) release(value.pop());`. If the release of an element can throw, `cutList(value, 0, release)` of the runtime. |
| union | the active arm |
| `Shared` | `if (leave(value))`, then the payload |
| map | `clearMap(value, release)`, if the values have something to release |
| task, async sequence, sequence | `value.close()`, `value.close()`, `value.return()` |
| function | `value.release()`, if the closure has one |
| interface | `value.release(object)`, if the class has something to release. `object` is `value.value`, or what the address in it names. |
| guard | `unlock(value, store)` |

## 7. Tasks and sequences

The body becomes a generator function. `Await` is `yield task`, `Yield` is `yield value`. In an async sequence `Yield` is `yield new Item(value)`, so that the runtime can tell an item from a task. An `Advance` that waits is `yield sequence.next()`. Closing a generator runs its `finally` blocks.

| Form | Output |
| --- | --- |
| task | an ordinary function with `return startTask(function* () { … }(), release);`. The parameters belong to the outer function. |
| sequence that owns something at `Start` | an ordinary function that creates the generator in place, calls `next()` once and returns it |
| any other sequence | `function* name(…) { … }`. `Start` is nothing. |
| async sequence | an ordinary function with `return startSequence(frame, release);`. `frame` is the generator, which has run up to its first `yield` if the body owns something at `Start`. |

`release` is the function for a result that nobody received, or `null` if a value of the result type needs no release. It is the hook of a class that has only a hook, otherwise the function of the type. The table of an interface value names its function in the same way.

A generator that has not started has no block to run, so closing it would release nothing. A sequence therefore begins with `Start`. Here it is a first `yield`, and the function calls `next()` once before it returns the generator. Closing it then runs the blocks around `Start`. If nothing has to be released there, closing a generator that has not started is already correct.

`writeBody(frame, source, plan, form)` returns the form of the output function with its routine. Functions and closures use it in the same way; a closure is never a sequence.

**Closing.** Closing is final: an error of a release or of a finalizer passes every handler around the suspension (LLD 00, section 5 of the compiler). In JavaScript `return()` runs the `finally` blocks, and a `catch` further out would catch their errors. So a handler that such an error can reach begins with a test:

    let closing = false;
    try {
        try {
            closing = true;
            try { value = yield task; } catch (error) { closing = false; throw error; }
            closing = false;
        } finally {
            child.close();
        }
    } catch (error) {
        if (closing) throw error;
        …
    }

Only a handler needs the test that has a suspension in its `try` and between the two a finalizer or a release that can fail. Only these suspensions set the variable. A handler inside a finalizer has no suspension in its `try`, so it works as always. A `yield` of a sequence cannot fail and needs no `catch`.

A finalizer can leave to a loop outside of it. JavaScript then ends the closing as well, and the body goes on. The variable is set to false where control arrives: after the loop for a `break`, as the first part of the step for a `continue`. Only a finalizer counts that has a suspension in its `try`: a `break` out of another one, inside a finalizer that runs because of the closing, does not end the closing.

## 8. Modules

A module of the program becomes one output module if it exports a selected function or contains an instance or a constant that is used. `emit/link` returns a binding for whatever a body refers to. If it is in another module, it adds an import once. The name under which it is exported comes from `selection/links`. A function of a native file is imported from there. For a function of a library the binding is the function that `emit/library` writes ([values.md](values.md), section 7). A `Link` is made for one file of `Links`: `new Link(program, links, file)`. Everything that it gives a binding is never assigned again, so a reference to it needs no other name. The frames of a function and of the closures inside it share this knowledge, because a closure uses the bindings of the function.

For each type function, table and shared constant it returns a binding at the first request and remembers that it has to be written. `emit/helper` writes them after the bodies, until nothing is left.

`emitModule` in `emit/module` writes one output module. `project/emission` calls it for each file, and tests call it directly.

1. The depth of each function is checked (section 9).
2. The functions in the order of the program, then the constants.
3. The exports in the order of `Links`. A function of another module is exported again without an import.
4. What `link` was asked for.
5. The runtime files that the module imports are added to `RuntimeFiles`.

The type functions of `emit/helper` are not exported. Each module has its own, only for the types it needs.

`site`, the constant with package and path for faults, exists if the module contains a check.

## 9. Limits

Three limits are reported as `JS_LIMIT`, with a place in the source. Nothing of the module is printed then.

| Message | Case | Measured |
| --- | --- | --- |
| Statements are nested too deep | more than 384 blocks of core inside each other. The body of a closure is inside the block that builds it. | in `emit/depth`, before the function is written, because `emit/body` and the printer both recurse over blocks. It goes over the operations with a list, so the depth does not matter there. The place is the operation that contains the first block that is too deep. |
| Types are nested too deep | more than 256 functions for types that call each other | in `emit/link`. A function that a body asks for has the depth 1, and one that another type function asks for first has one more than that. A type that was asked for before keeps its depth, so a recursive type is not affected. The place is the function whose body asked first. |
| Constant is nested too deep | more than 256 values with parts inside each other in one constant | in `emit/constant` while it is built. The place is the function or the constant that uses it. |

The parser accepts 128 levels, but a chain of `else if` is one block deeper for each test, and a constant that the compiler evaluated can have any depth. A test writes and runs functions with the largest depth. Closures need the most stack: 512 of them inside each other took about 70 % of the default stack of Node, so the limit is lower.

An expression has no limit, because a part of it gets a name (section 5).

**A mistake in this repository** is reported as `JS_INTERNAL`, with the place and the name of the function or the constant that was written, and the type if it was a function for a type. `emit/module` catches every error of the emission for this.

## 10. Tests

1. **Bodies by hand.** A test client builds a small `Program` from plain numbers: types, instances, bodies and facts. Each operation is emitted, printed and run in Node. `test/program/build.ts` has the types, constants and functions of such a program, `body.ts` one body and its facts, and `client.ts` the output and the answers of `layout`. `test/objects.test.mjs` does this for objects and arrays, `test/views.test.mjs` for unions and interface values, `test/constants.test.mjs` for constants and modules, `test/keys.test.mjs` for loans with a key and for shared memory, `test/closure.test.mjs` for closures, `test/callee.test.mjs` for calls of function values and for each kind of capture in LLD 06 of the compiler.
2. **Order.** The random bodies of the nesting test are emitted and run. The trace must be the one of the core interpreter. The bodies must contain calls: without an effect in between, a wrong order of open expressions cannot be noticed. If `flush` in `emit/frame` leaves the expressions open, this test has to fail.
3. **Releases.** Random bodies with owners, and a function that fails at a chosen call. For every way out, each owner is released once and in the order of the table. This runs with ordinary functions, tasks that are closed at each suspension, and written `finally`.
   Releases that throw are part of it: the others still run, and the last error arrives. If the body fails with E and then the releases A and B fail, the error is that of B. A test has this case for an ordinary function, for one with releases inside of each other, and for a task that is closed.
4. **Loans.** Random programs of functions that pass loans on, replace values and write fields. The result is compared with an interpreter in which every loan is an address. `test/loans.test.mjs` does this, also with function values, interfaces, returned loans, loans in fields and closures.
5. **Numbers.** Every operation, type and policy with limits and random bits, compared with exact arithmetic on `bigint`.
6. **Modules.** `test/module.test.mjs`: exports, imports between modules, runtime files, and each limit with the largest depth that works and one more.
7. **The interpreter of the frontend.** `test/evaluate.test.mjs` writes random bodies with every operation that the compiler can compute, and with scopes, owners, loops, handlers and finalizers. Each runs in `@evaluate/*` and, emitted, in Node. Events, values and faults must be equal. The test prints its seeds. `test/program/writer.mjs` writes the control and the owners, also for the test of the releases.
8. **Unions.** `test/unions.test.mjs`: from every union of two classes, a text, a number and absence into every other one that has an arm of it, as an argument, a local, a field, an element, a capture, the result of a branch and the result of a function, and each of them as the type of a parameter `T` in `T | B`.
9. **Sharing.** `test/sharing.test.mjs`: values that outside code sees, stored twice: with `readonly` fields only, with another field, with a changeable value in a `readonly` field, of a generic class in both forms, and returned by an external function that keeps them. `test/layout.test.mjs` has the rule for each form of a type.
10. **Interface values.** `test/interfaces.test.mjs`: calls and changes through an interface, a generic class behind one, and the release of what is behind one.
11. **Size and speed.** The cost tests of the package and the compiler itself.

## 11. The output compared with 0.2.0

A program behaves in the same way. The text differs: checks are written in place, there are no numbered helper functions, objects under construction are literals, an interface value is made by a constructor, and an address is passed only where a value is replaced.
