import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import type { Join } from "@core/build";
import type { BuiltInTarget } from "@core/call";
import { type Constant, ScalarConstant } from "@core/constant";
import type { OperationId } from "@core/operation";
import type { Taken } from "@core/place";
import { domainFloat32, type NumericDomain } from "@names/standard";
import { floating } from "@types/domains";
import { type BuiltIn, builtAfter, builtAt16, builtByteCount, builtCharacterCount, builtCode, builtCodeAt, builtCompare, builtContains,
    builtEnd, builtEndsWith, builtFind, builtFindLast, builtFromBytes, builtFromCode, builtIsEmpty, builtJoin, builtLower, builtNext,
    builtOffset16, builtParse, builtPrevious, builtSlice, builtSplit, builtStart, builtStartsWith, builtToBytes, builtTrim, builtUnits,
    builtUpper, builtWidth } from "@types/operations";
import type { TypeId } from "@types/type-rows";
import { Error, is, type mut, type uint32 } from "@platform/core";
import { formString, NumberShape, wide, width } from "../layout/shape.js";
import { type RuntimeFunction, runtimeAfterText, runtimeCodeAt, runtimeCompareText, runtimeCountBytes, runtimeCountCharacters,
    runtimeDecodeText, runtimeEncodeText, runtimeEndOf, runtimeFindLast, runtimeFindText, runtimeNextPlace, runtimePlaceAt, runtimePlaceIn,
    runtimePreviousPlace, runtimeReadDouble, runtimeReadInteger, runtimeReadSingle, runtimeReadWide, runtimeShowDouble, runtimeShowSingle,
    runtimeSliceText, runtimeSplitText, runtimeStartOf, runtimeTextOfCode, runtimeTrimText } from "../runtime/catalog.js";
import { Choice, type Expression } from "../tree/expression.js";
import { IntegerLiteral, TextLiteral, WideLiteral } from "../tree/literal.js";
import { operatorAdd, operatorEqual, operatorGreater } from "../tree/operator.js";
import type { Tree } from "../tree/tree.js";
import { faultSite } from "./compute.js";
import { binary, type ExpressionId, integer, invoke, member, text } from "./expression.js";
import type { FaultSite, Frame } from "./frame.js";
import { signed } from "./number.js";
import { incoming } from "./place.js";
import type { Source } from "./source.js";

// Whether the operation uses an input more than once.
export function reusesText(operation: BuiltIn): boolean {
    return operation.same(builtFind) || operation.same(builtSlice) || operation.same(builtFromBytes);
}

// The method of a JavaScript string or array that does the same, or null.
function sameMethod(operation: BuiltIn): string | null {
    if (operation.same(builtContains)) return "includes";
    if (operation.same(builtStartsWith)) return "startsWith";
    if (operation.same(builtEndsWith)) return "endsWith";
    if (operation.same(builtUpper)) return "toUpperCase";
    if (operation.same(builtLower)) return "toLowerCase";
    if (operation.same(builtCodeAt)) return "codePointAt";
    return operation.same(builtJoin) ? "join" : null;
}

// The runtime function that takes the same inputs and cannot fail, or null.
function sameFunction(operation: BuiltIn): RuntimeFunction | null {
    if (operation.same(builtByteCount)) return runtimeCountBytes;
    if (operation.same(builtCharacterCount)) return runtimeCountCharacters;
    if (operation.same(builtCompare)) return runtimeCompareText;
    if (operation.same(builtTrim)) return runtimeTrimText;
    if (operation.same(builtToBytes)) return runtimeEncodeText;
    if (operation.same(builtStart)) return runtimeStartOf;
    if (operation.same(builtEnd)) return runtimeEndOf;
    if (operation.same(builtFindLast)) return runtimeFindLast;
    if (operation.same(builtAt16)) return runtimePlaceAt;
    if (operation.same(builtAfter)) return runtimeAfterText;
    if (operation.same(builtNext)) return runtimeNextPlace;
    if (operation.same(builtPrevious)) return runtimePreviousPlace;
    if (operation.same(builtCode)) return runtimeCodeAt;
    return operation.same(builtFromCode) ? runtimeTextOfCode : null;
}

function method(tree: mut<Tree>, name: string, inputs: IdList<Expression>): ExpressionId {
    const callee = member(tree, inputs.at(0), name);
    let others = new IdList<Expression>();
    for (let position: uint32 = 1; position < inputs.count(); position += 1) others.append(inputs.at(position));
    return invoke(tree, callee, others);
}

// placeIn(text, position, …): the number of a position in this text.
function placeIn(frame: mut<Frame>, value: ExpressionId, position: ExpressionId, site: FaultSite): ExpressionId {
    let inputs = new IdList<Expression>();
    inputs.append(value);
    inputs.append(position);
    frame.locate(inputs, site);
    return frame.link.invoke(runtimePlaceIn, inputs);
}

function split(frame: mut<Frame>, inputs: IdList<Expression>, site: FaultSite): ExpressionId {
    const separator = frame.link.tree.expressions.at(inputs.at(1));
    if (is<TextLiteral>(separator) && separator.value !== "") return method(frame.link.tree, "split", inputs);
    let all = new IdList<Expression>();
    all.append(inputs.at(0));
    all.append(inputs.at(1));
    frame.locate(all, site);
    return frame.link.invoke(runtimeSplitText, all);
}

function find(frame: mut<Frame>, inputs: IdList<Expression>, site: FaultSite): ExpressionId {
    const from = inputs.count() === 3 ? placeIn(frame, inputs.at(0), inputs.at(2), site) : integer(frame.link.tree, 0);
    let all = new IdList<Expression>();
    all.append(inputs.at(0));
    all.append(inputs.at(1));
    all.append(from);
    return frame.link.invoke(runtimeFindText, all);
}

// Both positions are checked before their order.
function slice(frame: mut<Frame>, inputs: IdList<Expression>, site: FaultSite): ExpressionId {
    const value = inputs.at(0);
    const from = placeIn(frame, value, inputs.at(1), site);
    let all = new IdList<Expression>();
    all.append(value);
    all.append(from);
    if (inputs.count() === 2) return method(frame.link.tree, "slice", all);
    all.append(placeIn(frame, value, inputs.at(2), site));
    frame.locate(all, site);
    return frame.link.invoke(runtimeSliceText, all);
}

// decodeText(bytes.data, 0, bytes.count)
function fromBytes(frame: mut<Frame>, bytes: ExpressionId): ExpressionId {
    let inputs = new IdList<Expression>();
    inputs.append(member(frame.link.tree, bytes, "data"));
    inputs.append(integer(frame.link.tree, 0));
    inputs.append(member(frame.link.tree, bytes, "count"));
    return frame.link.invoke(runtimeDecodeText, inputs);
}

// The smallest and the largest number of an integer type.
function limits(tree: mut<Tree>, domain: NumericDomain, inputs: mut<IdList<Expression>>): void {
    const negative = signed(domain);
    if (wide(domain)) {
        inputs.append(tree.expressions.add(new WideLiteral(negative ? 0x8000_0000 : 0, 0, negative)));
        inputs.append(tree.expressions.add(new WideLiteral(negative ? 0x7fff_ffff : 0xffff_ffff, 0xffff_ffff, negative)));
        return;
    }
    const largest: uint32 = 0xffff_ffff >> (32 - width(domain));
    if (negative) {
        const half = (largest >> 1) + 1;
        inputs.append(tree.expressions.add(new IntegerLiteral(true, half)));
        inputs.append(integer(tree, half - 1));
        return;
    }
    inputs.append(integer(tree, 0));
    inputs.append(integer(tree, largest));
}

function parse(frame: mut<Frame>, source: Source, type: TypeId, value: ExpressionId): ExpressionId {
    const shape = source.layout.shapes.at(type);
    if (!is<NumberShape>(shape)) throw new Error("Expected a number type");
    const domain = shape.domain;
    if (floating(domain)) return frame.link.invoke1(domain.same(domainFloat32) ? runtimeReadSingle : runtimeReadDouble, value);
    let inputs = new IdList<Expression>();
    inputs.append(value);
    limits(frame.link.tree, domain, inputs);
    return frame.link.invoke(wide(domain) ? runtimeReadWide : runtimeReadInteger, inputs);
}

// How many units of UTF-16 a character has: code > 0xffff ? 2 : 1
function widthOf(tree: mut<Tree>, code: ExpressionId): ExpressionId {
    const last = integer(tree, 0xffff);
    const test = binary(tree, operatorGreater, code, last);
    const two = integer(tree, 2);
    const one = integer(tree, 1);
    return tree.expressions.add(new Choice(test, two, one));
}

// The call of an operation of a text or of a position. The type of `target` is the number type of `parse`.
export function textCall(frame: mut<Frame>, source: Source, id: OperationId, target: BuiltInTarget, inputs: IdList<Expression>): ExpressionId {
    const operation: BuiltIn = target.operation;
    const name = sameMethod(operation);
    if (name !== null) return method(frame.link.tree, name, inputs);
    const needed = sameFunction(operation);
    if (needed !== null) return frame.link.invoke(needed, inputs);
    const first = inputs.at(0);
    if (operation.same(builtUnits)) return member(frame.link.tree, first, "length");
    if (operation.same(builtWidth)) return widthOf(frame.link.tree, first);
    if (operation.same(builtParse)) return parse(frame, source, target.type, first);
    if (operation.same(builtFromBytes)) return fromBytes(frame, first);
    if (operation.same(builtIsEmpty)) {
        const empty = text(frame.link.tree, "");
        return binary(frame.link.tree, operatorEqual, first, empty);
    }
    if (operation.same(builtSplit)) return split(frame, inputs, faultSite(source, id, "Split"));
    if (operation.same(builtFind)) return find(frame, inputs, faultSite(source, id, "Find"));
    if (operation.same(builtSlice)) return slice(frame, inputs, faultSite(source, id, "Slice"));
    if (!operation.same(builtOffset16)) throw new Error("Unknown operation of a text");
    return placeIn(frame, first, inputs.at(1), faultSite(source, id, "Offset"));
}

// The type of a part, or null for a text that is a constant.
function partType(source: Source, value: Taken): TypeId | null {
    if (!is<Id<Constant>>(value)) return source.slot(value).type;
    const constant = source.program.rows.constants.at(value);
    return is<ScalarConstant>(constant) ? constant.type : null;
}

// The runtime function that writes a part, or null if `+` writes it as the language does.
function shown(source: Source, type: TypeId | null): RuntimeFunction | null {
    const shape = type === null ? null : source.layout.shapes.at(type);
    if (!is<NumberShape>(shape) || !floating(shape.domain)) return null;
    return shape.domain.same(domainFloat32) ? runtimeShowSingle : runtimeShowDouble;
}

// a + b + c. It begins with a text, because `+` would add two numbers.
export function joined(frame: mut<Frame>, source: Source, operation: Join): ExpressionId {
    let parts = new IdList<Expression>();
    let texts = false;
    for (let position: uint32 = 0; position < operation.parts.count; position += 1) {
        const value = source.code.body.rows.taken.at(source.code.body.rows.pool.at(operation.parts, position));
        const type = partType(source, value);
        const show = shown(source, type);
        const given = incoming(frame, source, value, null).value;
        parts.append(show === null ? given : frame.link.invoke1(show, given));
        if (position < 2 && (type === null || show !== null || source.layout.shapes.form(type).same(formString))) texts = true;
    }
    let result = texts ? parts.at(0) : text(frame.link.tree, "");
    for (let position: uint32 = texts ? 1 : 0; position < parts.count(); position += 1) {
        result = binary(frame.link.tree, operatorAdd, result, parts.at(position));
    }
    return result;
}
