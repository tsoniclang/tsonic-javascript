import { IdList } from "@base/id-list";
import type { ExternalId } from "@core/key";
import type { Program } from "@program/program";
import { Error, type mut, type uint32 } from "@platform/core";
import { runtimeErrorFrom, runtimeTextFrom } from "../runtime/catalog.js";
import { accessMember, type ConversionForm, convertFunction, convertNull, convertSame, convertText, convertUndefined, convertUnion,
    type FunctionLink, formRead, formWrite } from "../selection/library.js";
import { Binding } from "../tree/binding.js";
import type { Block } from "../tree/block.js";
import { Arrow, Assign, Choice, type Expression } from "../tree/expression.js";
import { keywordEmpty } from "../tree/literal.js";
import { FunctionItem } from "../tree/module.js";
import { operatorCoalesce, operatorEqual, operatorTypeof } from "../tree/operator.js";
import { plainRoutine, Routine } from "../tree/routine.js";
import { Caught, Constant, Evaluate, Protect, Raise, Return, type Statement } from "../tree/statement.js";
import { binary, type ExpressionId, invoke, invoke1, member, nothing, reference, text, unary } from "./expression.js";
import type { Link } from "./link.js";

// Conversions are given by their position. `taking` is the direction from the library to the program.

// Whether a value can be different after the conversion.
function changes(link: Link, at: uint32, taking: boolean): boolean {
    const row = link.links.functions.conversion(at);
    const kind = row.kind;
    if (kind.same(convertSame)) return false;
    if (kind.same(convertText)) return taking;
    if (kind.same(convertUndefined)) return true;
    // What a library throws has to be converted, so its functions always change.
    if (taking && (kind.same(convertFunction) || kind.same(convertNull))) return true;
    let part = at + 1;
    for (let index: uint32 = 0; index < row.parts; index += 1) {
        const inward = kind.same(convertFunction) && index + 1 < row.parts;
        if (changes(link, part, inward ? !taking : taking)) return true;
        part = link.links.functions.after(part);
    }
    return false;
}

// Whether the conversion uses the value once, at the place where it is written.
function single(link: Link, at: uint32, taking: boolean): boolean {
    const kind = link.links.functions.conversion(at).kind;
    if (kind.same(convertText) || !changes(link, at, taking)) return true;
    return (kind.same(convertNull) || kind.same(convertUndefined)) && !changes(link, at + 1, taking);
}

// What `typeof` says about a value of this part of a union.
function sort(kind: ConversionForm): string {
    if (kind.same(convertText)) return "string";
    if (kind.same(convertFunction)) return "function";
    throw new Error("A part of a union that cannot be told apart");
}

// typeof value === "string" ? textFrom(value) : value
function unionConverted(link: mut<Link>, at: uint32, value: ExpressionId, taking: boolean): ExpressionId {
    const end = link.links.functions.after(at);
    let result = value;
    let part = at + 1;
    while (part < end) {
        if (changes(link, part, taking)) {
            const kind = link.links.functions.conversion(part).kind;
            const found = unary(link.tree, operatorTypeof, value);
            const wanted = text(link.tree, sort(kind));
            const test = binary(link.tree, operatorEqual, found, wanted);
            const yes = converted(link, part, value, taking);
            result = link.tree.expressions.add(new Choice(test, yes, result));
        }
        part = link.links.functions.after(part);
    }
    return result;
}

// A library can give `undefined` for absence. It gets what the link says.
function optional(link: mut<Link>, at: uint32, value: ExpressionId, taking: boolean): ExpressionId {
    const absent = !taking && link.links.functions.conversion(at).kind.same(convertUndefined);
    const empty = absent ? link.tree.expressions.add(keywordEmpty) : nothing(link.tree);
    const known = taking || !changes(link, at + 1, taking) ? binary(link.tree, operatorCoalesce, value, empty) : value;
    if (!changes(link, at + 1, taking)) return known;
    const none = nothing(link.tree);
    const test = binary(link.tree, operatorEqual, known, none);
    const inside = converted(link, at + 1, value, taking);
    return link.tree.expressions.add(new Choice(test, empty, inside));
}

// A function that converts what it gets in one direction and what it gives in the other.
function between(link: mut<Link>, at: uint32, value: ExpressionId, taking: boolean): ExpressionId {
    const count = link.links.functions.conversion(at).parts - 1;
    let parameters = new IdList<Binding>();
    let inputs = new IdList<Expression>();
    let part = at + 1;
    for (let index: uint32 = 0; index < count; index += 1) {
        const binding = link.tree.bindings.add(new Binding(null));
        parameters.append(binding);
        const input = reference(link.tree, binding);
        inputs.append(converted(link, part, input, !taking));
        part = link.links.functions.after(part);
    }
    const call = invoke(link.tree, value, inputs);
    const body = taking ? guarded(link, part, call) : answered(link, part, call, false);
    const run = link.tree.bindings.run(parameters);
    return link.tree.expressions.add(new Arrow(new Routine(run, body)));
}

// The value after its conversion. It is a reference if the conversion is not `single`.
function converted(link: mut<Link>, at: uint32, value: ExpressionId, taking: boolean): ExpressionId {
    if (!changes(link, at, taking)) return value;
    const kind = link.links.functions.conversion(at).kind;
    if (kind.same(convertFunction)) return between(link, at, value, taking);
    if (kind.same(convertUnion)) return unionConverted(link, at, value, taking);
    if (!kind.same(convertText)) return optional(link, at, value, taking);
    const target = link.runtime(runtimeTextFrom);
    const callee = reference(link.tree, target);
    return invoke1(link.tree, callee, value);
}

// return textFrom(call)
function answered(link: mut<Link>, at: uint32, call: ExpressionId, taking: boolean): Block {
    let statements = new IdList<Statement>();
    let value = call;
    if (!single(link, at, taking)) {
        const result = link.tree.bindings.add(new Binding("result"));
        statements.append(link.tree.addStatement(new Constant(result, call)));
        value = reference(link.tree, result);
    }
    const last = converted(link, at, value, taking);
    statements.append(link.tree.addStatement(new Return(last)));
    return link.tree.block(statements);
}

// try { … } catch (error) { throw errorFrom(error); }
function protect(link: mut<Link>, body: Block): Block {
    const caught = link.tree.bindings.add(new Binding("error"));
    const target = link.runtime(runtimeErrorFrom);
    const callee = reference(link.tree, target);
    const thrown = reference(link.tree, caught);
    const error = invoke1(link.tree, callee, thrown);
    let handler = new IdList<Statement>();
    handler.append(link.tree.addStatement(new Raise(error)));
    const block = link.tree.block(handler);
    let statements = new IdList<Statement>();
    statements.append(link.tree.addStatement(new Protect(body, new Caught(caught, block, null))));
    return link.tree.block(statements);
}

// A call of a library, whose errors are converted too.
function guarded(link: mut<Link>, at: uint32, call: ExpressionId): Block {
    const body = answered(link, at, call, true);
    return protect(link, body);
}

function stored(link: mut<Link>, target: ExpressionId, value: ExpressionId): Block {
    const write = link.tree.expressions.add(new Assign(target, value));
    let statements = new IdList<Statement>();
    statements.append(link.tree.addStatement(new Evaluate(write)));
    const body = link.tree.block(statements);
    return protect(link, body);
}

// What a module exports: the function or the value of a link.
function exported(link: mut<Link>, row: FunctionLink): ExpressionId {
    const inside = row.target.access.same(accessMember);
    const binding = link.library(row.target, inside ? "library" : row.target.name);
    const value = reference(link.tree, binding);
    return inside ? member(link.tree, value, row.target.name) : value;
}

// The function of this module for a function of a library.
export function writeLibrary(link: mut<Link>, program: Program, id: ExternalId): void {
    const row = link.links.functions.at(id);
    let parameters = new IdList<Binding>();
    let inputs = new IdList<Expression>();
    let part = row.first;
    for (let position: uint32 = 0; position < program.rows.externals.at(id).signature.inputs.count; position += 1) {
        const binding = link.tree.bindings.add(new Binding(null));
        parameters.append(binding);
        const input = reference(link.tree, binding);
        inputs.append(converted(link, part, input, false));
        part = link.links.functions.after(part);
    }
    const target = exported(link, row);
    const called = row.form.same(formRead) || row.form.same(formWrite) ? target : invoke(link.tree, target, inputs);
    const body = row.form.same(formWrite) ? stored(link, called, inputs.at(0)) : guarded(link, part, called);
    const run = link.tree.bindings.run(parameters);
    const binding = link.external(program, id);
    link.item(new FunctionItem(binding, plainRoutine, new Routine(run, body)));
}
