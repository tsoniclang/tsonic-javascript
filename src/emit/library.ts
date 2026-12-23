import { IdList } from "@base/id-list";
import type { ExternalId } from "@core/key";
import type { TypeId } from "@types/type-rows";
import { Error, is, move, type mut, type owned, type uint32 } from "@platform/core";
import { ClassShape } from "../layout/shape.js";
import { accessMember, accessObject, type FieldLink, formBase, formMake, formNativeNew, formNew, formRead, formWrite, type FunctionLink,
    places } from "../selection/library.js";
import { Binding } from "../tree/binding.js";
import type { Block } from "../tree/block.js";
import { Assign, Element, type Expression, FieldValue } from "../tree/expression.js";
import { FunctionItem } from "../tree/module.js";
import { operatorNotEqual } from "../tree/operator.js";
import { plainRoutine, Routine } from "../tree/routine.js";
import { Constant, Evaluate, If, Return, type Statement } from "../tree/statement.js";
import type { Closed } from "./closed.js";
import { answered, converted, guarded, Passage, protect } from "./convert.js";
import { binary, create, type ExpressionId, invoke, member, nothing, object, reference } from "./expression.js";
import type { Link } from "./link.js";

function stored(link: mut<Link>, target: ExpressionId, value: ExpressionId): Block {
    const write = link.tree.expressions.add(new Assign(target, value));
    let statements = new IdList<Statement>();
    statements.append(link.tree.addStatement(new Evaluate(write)));
    const body = link.tree.block(statements);
    return protect(link, body);
}

// The function or the value of a link: a member of an object, what a module exports, or a member of that.
function reached(link: mut<Link>, row: FunctionLink, self: ExpressionId | null): ExpressionId {
    if (self !== null) return member(link.tree, self, row.target.name);
    const inside = row.target.access.same(accessMember);
    const binding = link.library(row.target, inside ? "library" : row.target.name);
    const module = reference(link.tree, binding);
    const value = inside ? member(link.tree, module, row.target.name) : module;
    const name = row.member;
    return name === null ? value : member(link.tree, value, name);
}

function returning(link: mut<Link>, value: ExpressionId): Block {
    let statements = new IdList<Statement>();
    statements.append(link.tree.addStatement(new Return(value)));
    return link.tree.block(statements);
}

// A member of a native file. It gets the values as they are, with a base and a key for each loan for change.
function passed(link: mut<Link>, types: Closed, id: ExternalId, row: FunctionLink): Routine {
    const external = types.program.rows.externals.at(id);
    const signature = external.signature;
    const method = row.target.access.same(accessObject);
    const placed = method && types.program.rows.inputs.at(types.program.rows.pool.at(signature.inputs, 0)).content.mutable();
    let parameters = new IdList<Binding>();
    let inputs = new IdList<Expression>();
    for (let position: uint32 = 0; position < signature.inputs.count + places(types.program, external); position += 1) {
        const binding = link.tree.bindings.add(new Binding(null));
        parameters.append(binding);
        inputs.append(reference(link.tree, binding));
    }
    let given = new IdList<Expression>();
    const own: uint32 = !method ? 0 : placed ? 2 : 1;
    for (let position = own; position < inputs.count(); position += 1) given.append(inputs.at(position));
    let self: ExpressionId | null = null;
    if (placed) self = link.tree.expressions.add(new Element(inputs.at(0), inputs.at(1)));
    else if (method) self = inputs.at(0);
    const target = reached(link, row, self);
    const call = row.form.same(formNativeNew) ? create(link.tree, target, given) : invoke(link.tree, target, given);
    const body = returning(link, call);
    const run = link.tree.bindings.run(parameters);
    return new Routine(run, body);
}

// A function or a value of a library. All values are converted on their way.
function carried(link: mut<Link>, types: Closed, id: ExternalId, row: FunctionLink): Routine {
    const signature = types.program.rows.externals.at(id).signature;
    let parameters = new IdList<Binding>();
    let inputs = new IdList<Expression>();
    let self: ExpressionId | null = null;
    let part = link.links.functions.first(row.owner);
    for (let position: uint32 = 0; position < signature.inputs.count; position += 1) {
        const binding = link.tree.bindings.add(new Binding(null));
        parameters.append(binding);
        const input = reference(link.tree, binding);
        if (position === 0 && row.target.access.same(accessObject)) {
            self = input;
            continue;
        }
        const type = types.program.rows.inputs.at(types.program.rows.pool.at(signature.inputs, position)).type;
        inputs.append(converted(link, types, new Passage(part, type, false), input));
        part = link.links.functions.conversions.after(part);
    }
    const result = new Passage(part, signature.result, true);
    const body = called(link, types, row, result, new Operands(self, move(inputs)));
    const run = link.tree.bindings.run(parameters);
    return new Routine(run, body);
}

// The object of a member, and the inputs after their conversion.
class Operands {
    readonly self: ExpressionId | null;
    readonly inputs: IdList<Expression>;

    constructor(self: ExpressionId | null, inputs: owned<IdList<Expression>>) {
        this.self = self;
        this.inputs = move(inputs);
    }
}

function called(link: mut<Link>, types: Closed, row: FunctionLink, result: Passage, operands: Operands): Block {
    const self = operands.self;
    if (self !== null && row.form.same(formBase)) return answered(link, types, result, self);
    const target = reached(link, row, self);
    if (row.form.same(formWrite)) return stored(link, target, operands.inputs.at(0));
    if (row.form.same(formRead)) return guarded(link, types, result, target);
    const call = row.form.same(formNew) ? create(link.tree, target, operands.inputs) : invoke(link.tree, target, operands.inputs);
    return guarded(link, types, result, call);
}

function dataShape(types: Closed, type: TypeId): ClassShape {
    const shape = types.layout.shapes.at(type);
    if (!is<ClassShape>(shape)) throw new Error("Expected plain data");
    return shape;
}

// The constructor of a class of plain data. An optional field begins empty.
function made(link: mut<Link>, types: Closed, id: ExternalId): Routine {
    const shape = dataShape(types, types.program.rows.externals.at(id).signature.result);
    let parameters = new IdList<Binding>();
    let fields = new IdList<FieldValue>();
    for (let position: uint32 = 0; position < shape.layout.fields.count; position += 1) {
        const name = types.program.rows.fields.at(types.program.rows.pool.at(shape.layout.fields, position)).name;
        if (fieldOf(link, shape, name).optional) {
            const empty = nothing(link.tree);
            fields.append(link.tree.fields.add(new FieldValue(name, empty)));
            continue;
        }
        const binding = link.tree.bindings.add(new Binding(name));
        parameters.append(binding);
        const value = reference(link.tree, binding);
        fields.append(link.tree.fields.add(new FieldValue(name, value)));
    }
    const result = object(link.tree, fields);
    const body = returning(link, result);
    const run = link.tree.bindings.run(parameters);
    return new Routine(run, body);
}

function fieldOf(link: Link, shape: ClassShape, name: string): FieldLink {
    const row = link.links.functions.object(shape.layout.form.external);
    for (let position = row.first; position < row.last; position += 1) {
        const field = link.links.functions.field(position);
        if (field.name === name) return field;
    }
    throw new Error("A field of plain data without a link");
}

function typeOf(types: Closed, shape: ClassShape, name: string): TypeId {
    for (let position: uint32 = 0; position < shape.layout.fields.count; position += 1) {
        const field = types.program.rows.fields.at(types.program.rows.pool.at(shape.layout.fields, position));
        if (field.name === name) return field.type;
    }
    throw new Error("A link for a field that plain data does not have");
}

// The value of a field for the library, or its fixed value.
function fieldValue(link: mut<Link>, types: Closed, shape: ClassShape, field: FieldLink, value: ExpressionId): ExpressionId {
    const fixed = field.fixed;
    if (fixed !== null) return link.tree.expressions.add(fixed);
    const own = member(link.tree, value, field.name);
    const way = new Passage(link.links.functions.first(field.owner), typeOf(types, shape, field.name), false);
    return converted(link, types, way, own);
}

// if (value.recursive !== null) made.recursive = value.recursive;
function whenPresent(link: mut<Link>, field: FieldLink, value: ExpressionId, target: ExpressionId, given: ExpressionId): Statement {
    const own = member(link.tree, value, field.name);
    const none = nothing(link.tree);
    const test = binary(link.tree, operatorNotEqual, own, none);
    const place = member(link.tree, target, field.name);
    const write = link.tree.expressions.add(new Assign(place, given));
    let statements = new IdList<Statement>();
    statements.append(link.tree.addStatement(new Evaluate(write)));
    const block = link.tree.block(statements);
    return new If(test, block, null);
}

// The function that makes an object for a library from plain data.
export function writeObject(link: mut<Link>, types: Closed, type: TypeId): void {
    const shape = dataShape(types, type);
    const row = link.links.functions.object(shape.layout.form.external);
    const input = link.tree.bindings.add(new Binding("value"));
    const value = reference(link.tree, input);
    const name = link.tree.bindings.add(new Binding("made"));
    const target = reference(link.tree, name);
    let fields = new IdList<FieldValue>();
    let later = new IdList<Statement>();
    for (let position = row.first; position < row.last; position += 1) {
        const field = link.links.functions.field(position);
        const given = fieldValue(link, types, shape, field, value);
        if (field.optional) {
            const write = whenPresent(link, field, value, target, given);
            later.append(link.tree.addStatement(write));
        } else fields.append(link.tree.fields.add(new FieldValue(field.name, given)));
    }
    const start = object(link.tree, fields);
    let statements = new IdList<Statement>();
    statements.append(link.tree.addStatement(new Constant(name, start)));
    for (let position: uint32 = 0; position < later.count(); position += 1) statements.append(later.at(position));
    statements.append(link.tree.addStatement(new Return(target)));
    const body = link.tree.block(statements);
    let parameters = new IdList<Binding>();
    parameters.append(input);
    const run = link.tree.bindings.run(parameters);
    const binding = link.object(type);
    link.item(new FunctionItem(binding, plainRoutine, new Routine(run, body)));
}

// The function of this module for a function without a body.
export function writeLibrary(link: mut<Link>, types: Closed, id: ExternalId): void {
    const row = link.links.functions.at(id);
    let routine: Routine;
    if (row.form.native) routine = passed(link, types, id, row);
    else if (row.form.same(formMake)) routine = made(link, types, id);
    else routine = carried(link, types, id, row);
    const binding = link.external(types.program, id);
    link.item(new FunctionItem(binding, plainRoutine, routine));
}
