// Small functions and closures that several tests use.
import { Program, target } from "./build.mjs";

export function start() {
    const program = new Program(), { int32 } = program;
    return { program, int32, pixel: program.record("Pixel", { red: int32, blue: int32 }),
        reads: program.callable([], int32), takes: program.callable([int32]) };
}

export const value = (code, place, type = code.types[place[0]]) => code.copy(code.temporary(type), place);
export const add = (code, left, right) => code.compute(code.temporary(code.program.int32), "Add", left, right);

// () => it + 1, or with a loan of the number
export function reader(program, content = "value", place = it => [it], type = program.int32) {
    const code = program.code(), it = code.captured(type, content), out = code.output(program.int32);
    code.leave(out, add(code, content === "value" ? place(it) : [it, target(type), ...place(it).slice(1)], 1));
    return code.doneClosure(out);
}

// n => { it = it + n; }
export function counter(program, content = "change") {
    const code = program.code(), it = code.captured(program.int32, content), n = code.input(program.int32);
    const place = content === "value" ? [it] : [it, target(program.int32)];
    code.write(place, add(code, place, [n]));
    return code.doneClosure();
}

// A function that ends with this value.
export function finish(code, name, from, type = code.types[from], content = "value") {
    const out = code.output(type, content);
    code.leave(out, from);
    return code.done(name, out, type, content);
}

// set(it, number): replaces what the loan refers to.
export function setter(program, type = program.int32) {
    const code = program.code(), it = code.input(type, "change"), from = code.input(type);
    code.write([it, target(type)], from);
    return code.done("set");
}
