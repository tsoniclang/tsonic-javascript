import type { TypeId } from "@types/type-rows";
import { is, type mut } from "tsonic/core";
import { Error } from "tsonic/resources";
import type { Layout } from "../layout/layout.js";
import { ResourceShape } from "../layout/shape.js";
import { type Counting, countingAcross, countingLocal } from "../layout/thread.js";
import { type RuntimeFunction, runtimeKeepLocal, runtimeLeave, runtimeLeaveAcross, runtimeRetain, runtimeRetainAcross, runtimeShare,
    runtimeShareAcross, runtimeUpgrade, runtimeUpgradeAcross } from "../runtime/catalog.js";
import { type ExpressionId, invoke1, reference } from "./expression.js";
import type { Link } from "./link.js";

function countingOf(layout: Layout, handle: TypeId): Counting {
    const shape = layout.shapes.at(handle);
    const payload = is<ResourceShape>(shape) ? shape.payload : null;
    if (payload === null) throw new Error("Expected a shared value");
    return layout.threads.counting(payload);
}

function call(link: mut<Link>, needed: RuntimeFunction, input: ExpressionId): ExpressionId {
    const binding = link.runtime(needed);
    const callee = reference(link.tree, binding);
    return invoke1(link.tree, callee, input);
}

// `handle` is the type of the `Shared`.
export function share(link: mut<Link>, layout: Layout, handle: TypeId, value: ExpressionId): ExpressionId {
    const counting = countingOf(layout, handle);
    if (counting.same(countingAcross)) return call(link, runtimeShareAcross, value);
    const made = call(link, runtimeShare, value);
    return counting.same(countingLocal) ? call(link, runtimeKeepLocal, made) : made;
}

// `handle` is the type of the `Weak`.
export function upgrade(link: mut<Link>, layout: Layout, handle: TypeId, value: ExpressionId): ExpressionId {
    return call(link, countingOf(layout, handle).same(countingAcross) ? runtimeUpgradeAcross : runtimeUpgrade, value);
}

// The function that adds an owner.
export function retainer(link: mut<Link>, layout: Layout, handle: TypeId): ExpressionId {
    const binding = link.runtime(countingOf(layout, handle).same(countingAcross) ? runtimeRetainAcross : runtimeRetain);
    return reference(link.tree, binding);
}

// Gives one owner away and tells whether it was the last one.
export function leave(link: mut<Link>, layout: Layout, handle: TypeId, value: ExpressionId): ExpressionId {
    return call(link, countingOf(layout, handle).same(countingAcross) ? runtimeLeaveAcross : runtimeLeave, value);
}
