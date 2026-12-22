import { AbsentConstant, type ConstantId, ScalarConstant, TextConstant } from "@core/constant";
import type { Program } from "@program/program";
import { domainFloat32, NumericDomain } from "@names/standard";
import { floating, kindBoolean } from "@types/domains";
import type { Scalar } from "@types/value";
import { is, type mut, type uint32 } from "tsonic/core";
import { Error } from "tsonic/resources";
import { wide } from "../layout/shape.js";
import { FloatLiteral, IntegerLiteral, keywordNull, TruthLiteral, WideLiteral } from "../tree/literal.js";
import type { Tree } from "../tree/tree.js";
import { type ExpressionId, integer, text } from "./expression.js";
import { signed, width } from "./number.js";

function number(tree: mut<Tree>, domain: NumericDomain, high: uint32, low: uint32): ExpressionId {
    if (floating(domain)) return tree.expressions.add(new FloatLiteral(high, low, domain.same(domainFloat32)));
    if (wide(domain)) return tree.expressions.add(new WideLiteral(high, low, signed(domain)));
    const bits = width(domain);
    let mask: uint32 = 0xffff_ffff;
    if (bits === 8) mask = 0xff;
    else if (bits === 16) mask = 0xffff;
    const value = low & mask;
    if (!signed(domain) || value <= (mask >> 1)) return integer(tree, value);
    return tree.expressions.add(new IntegerLiteral(true, (mask - value) + 1));
}

export function scalar(tree: mut<Tree>, value: Scalar): ExpressionId {
    const subject = value.kind.subject;
    if (is<NumericDomain>(subject)) return number(tree, subject, value.bits.high, value.bits.low);
    if (value.kind.same(kindBoolean)) return tree.expressions.add(new TruthLiteral(value.bits.low !== 0));
    // An index.
    return integer(tree, value.bits.low);
}

// A constant without parts. The others belong to a module and come from the link.
export function simple(tree: mut<Tree>, program: Program, id: ConstantId): ExpressionId {
    const constant = program.rows.constants.at(id);
    if (is<ScalarConstant>(constant)) return scalar(tree, constant.value);
    if (is<TextConstant>(constant)) return text(tree, constant.value);
    if (is<AbsentConstant>(constant)) return tree.expressions.add(keywordNull);
    throw new Error("Expected a constant without parts");
}
