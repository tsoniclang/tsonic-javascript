import { shareConstant } from "./constants.js";
import { fault, faultParameters } from "./numbers.js";
import type { ImplicitlyCopyable, mut, uint32 } from "./platform/core.js";
import { symbol } from "./release.js";
import { item, editRow, appendRow, createList, replaceRow, rowCount, type List } from "./platform/rows.js";
import type { CheckedUse, NodeRef, TypeRef } from "@tsonic/host";
import { parameter, resultHome, taggedPayload } from "./locations.js";
import { input, ungroup } from "./plan.js";
import { concat, join, join3, join4, join5, quote } from "./text.js";
import type { Frame } from "./frame.js";
import type { Body } from "./body.js";

// A compile-time description only. No runtime accessor object or delayed writeback.
export class Place implements ImplicitlyCopyable {
    readonly base: string;
    readonly key: string | null;
    readonly setup: string;

    constructor(base: string, key: string | null, setup: string) {
        this.base = base;
        this.key = key;
        this.setup = setup;
    }

    read(): string { return this.key === null ? this.base : join4(this.base, "[", this.key, "]"); }

    withSetup(text: string): string { return this.setup === "" ? text : join4("(", this.setup, text, ")"); }
}

export class Alias implements ImplicitlyCopyable {
    readonly binding: NodeRef;
    readonly place: Place;

    constructor(NodeRef: NodeRef, place: Place) {
        this.binding = NodeRef;
        this.place = place;
    }
}

export function emitVariable(emitter: mut<Body>, ctx: Frame, use: CheckedUse): Place {
    const role = use.kind();
    if (role === "Receiver" || role === "ReceiverCopy") {
        const home = emitter.plan.homes.at(item(emitter.plan.entries, ctx.id).receiverHome);
        const selector = home.dynamic || home.selector === null ? concat(emitter.plan.prefix, "receiverKey") : home.selector;
        return new Place(emitter.receiver, home.indirect ? selector : null, "");
    }
    if (role === "ParameterRead" || role === "ParameterPlace" || role === "ParameterCopy") {
        const position = parameter(use);
        const name = input(emitter.plan, item(emitter.plan.entries, ctx.id), position);
        if (emitter.plan.homes.at(item(item(emitter.plan.entries, ctx.id).homes, position)).indirect) return new Place(name, emitter.selector(ctx, position), "");
        return new Place(name, item(emitter.plan.entries, ctx.id).boxedParameter(position) ? "0" : null, "");
    }
    const binding = use.local();
    for (let i: uint32 = 0; i < rowCount(emitter.aliases); i += 1) {
        const alias = item(emitter.aliases, i);
        if (alias.binding.same(binding)) return alias.place;
    }
    return new Place(emitter.local(ctx, binding), item(emitter.plan.entries, ctx.id).isBoxed(binding) ? "0" : null, "");
}

export function emitAddress(emitter: mut<Body>, ctx: Frame, site: NodeRef, repeat: boolean, payload: boolean): Place {
    const useRead = ungroup(ctx.program, item(emitter.plan.entries, ctx.id), site);
    const use = useRead.value();
    if (payload && taggedPayload(emitter.plan, use)) {
        const container = emitAddress(emitter, ctx, site, false, false);
        if (!repeat) return new Place(container.read(), quote("value"), container.setup);
        const temp = emitter.temp();
        return new Place(temp, quote("value"), join5(container.setup, temp, " = ", container.read(), ", "));
    }
    const captured = item(emitter.plan.entries, ctx.id).captured(ctx.program, emitter.captures, site);
    if (captured !== null) return new Place(captured.name, captured.boxed ? "0" : null, "");
    const role = use.kind();
    const childrenRead = ctx.source.value().node(use.node());
    const children = childrenRead.value().children();
    if (role === "SourceCall" || role === "MethodCall" || role === "ValueCall" || role === "ExternalCall") {
        const result = resultHome(emitter.plan, use);
        if (result === null || !emitter.plan.homes.at(result).indirect) return new Place(emitInvocation(emitter, ctx, use, null), null, "");
        const selector = emitter.plan.homes.at(result).selector;
        if (!emitter.plan.homes.at(result).dynamic && selector !== null) return new Place(emitInvocation(emitter, ctx, use, null), selector, "");
        emitter.keyBuffer = true;
        const buffer = concat(emitter.plan.prefix, "keys");
        const base = emitter.temp();
        const key = emitter.temp();
        return new Place(base, key, concat(join4(base, " = ", emitInvocation(emitter, ctx, use, buffer), ", "), join4(key, " = ", buffer, "[0], ")));
    }
    if (role === "Conditional") {
        const condition = emitter.expression(ctx, children.at(0), null, false);
        const first = emitAddress(emitter, ctx, children.at(1), false, payload);
        const second = emitAddress(emitter, ctx, children.at(2), false, payload);
        if (first.key === null ? second.key === null : second.key !== null && first.key === second.key) {
            const base = concat(join3("(", condition, " ? "),
            join4(first.withSetup(first.base), " : ", second.withSetup(second.base), ")"));
            return new Place(base, first.key, "");
        }
        if (first.key === null || second.key === null) return new Place(emitter.fail(ctx, site, "Incompatible conditional places"), null, "");
        const base = emitter.temp();
        const key = emitter.temp();
        const choose = concat(concat(join5(condition, " ? (", first.setup, base, " = "), join5(first.base, ", ", key, " = ", first.key)),
            concat(join5(") : (", second.setup, base, " = ", second.base), join5(", ", key, " = ", second.key, ")")));
        return new Place(base, key, join3("(", choose, "), "));
    }
    if (role === "FieldRead" || role === "FieldPlace" || role === "FieldCopy") {
        const base = emitter.expression(ctx, children.at(0), null, true);
        const field = ctx.program.declaration(use.declaration()).value().name();
        const key = quote(field);
        if (use.fieldAccess() === "Mut" && (role !== "FieldPlace" || use.fieldInstallation() === "Value")) {
            const grantId = emitter.plan.grant(use.declaration());
            const grant = emitter.plan.homes.at(grantId);
            if (grant.indirect) {
                const fixed = grant.selector;
                const dynamic = grant.dynamic || fixed === null;
                const holder = repeat || dynamic ? emitter.temp() : base;
                const selector = dynamic ? join4(holder, "[", quote(concat(emitter.plan.prefix, field)), "]") : fixed;
                return new Place(join4(holder, "[", key, "]"), selector, holder === base ? "" : join4(holder, " = ", base, ", "));
            }
        }
        if (!repeat) return new Place(base, key, "");
        const temp = emitter.temp();
        return new Place(temp, key, join4(temp, " = ", base, ", "));
    }
    if (role === "PayloadRead" || role === "PayloadCopy" || role === "PayloadPlace") {
        const base = emitter.expression(ctx, children.at(0), null, true);
        if (!repeat) return new Place(base, quote("value"), "");
        const temp = emitter.temp();
        return new Place(temp, quote("value"), join4(temp, " = ", base, ", "));
    }
    if (role === "IndexRead" || role === "IndexPlace" || role === "IndexCopy") {
        const base = emitter.expression(ctx, children.at(0), null, true);
        const index = emitter.expression(ctx, children.at(1), null, false);
        const dynamic = use.indexMode() === "Dynamic";
        if (!repeat && !dynamic) return new Place(base, index, "");
        const holder = emitter.temp();
        const offset = emitter.temp();
        let checked = index;
        if (dynamic) {
            const location = emitter.plan.faultSite(ctx.id, site, "Index");
            const verify = emitter.plan.output(ctx.id).helpers.define("index", concat("array, index", faultParameters),
                join3("    if (!(index >= 0 && index < array.length)) ", fault("Bounds"), "\n    return index;"));
            checked = concat(join4(verify, "(", holder, ", "), join4(index, ", ", location, ")"));
        }
        return new Place(holder, offset, concat(join4(holder, " = ", base, ", "), join4(offset, " = ", checked, ", ")));
    }
    if (role === "ParameterRead" || role === "ParameterPlace" || role === "ParameterCopy"
        || role === "LocalRead" || role === "LocalCopy" || role === "LocalPlace" || role === "Receiver") {
        return emitVariable(emitter, ctx, use);
    }
    return new Place(emitter.fail(ctx, site, concat("Cannot address ", role)), null, "");
}

export function emitTake(emitter: mut<Body>, origin: Place): string {
    const saved = emitter.temp();
    return concat(join5("(", origin.setup, saved, " = ", origin.read()),
            join5(", ", origin.read(), " = void 0, ", saved, ")"));
}

export function emitAcquire(emitter: mut<Body>, release: string): string {
    const slot = emitter.temp();
    appendRow(emitter.pending, concat(join4("if (", slot, " !== void 0) { ", release), join5("(", slot, "); ", slot, " = void 0; }")));
    return slot;
}

export function emitArgument(emitter: mut<Body>, ctx: Frame, site: NodeRef, type: TypeRef, owned: boolean, later: boolean, transfers: mut<List<string>>): string {
    const value = emitter.expression(ctx, site, type, !owned);
    if (!owned || !later) return value;
    const drop = symbol(ctx.program, emitter.plan, ctx.id, site, type);
    if (drop === null) return value;
    const slot = emitAcquire(emitter, drop);
    appendRow(transfers, concat(slot, " = void 0"));
    return join5("(", slot, " = ", value, ")");
}

export function emitHandoff(emitter: mut<Body>, values: mut<List<string>>, transfers: List<string>): void {
    if (rowCount(transfers) === 0) return;
    // No owner leaves the preparation scope until the final operand succeeds.
    const last = rowCount(values) - 1;
    const saved = emitter.temp();
    const expression = concat(join4("(", saved, " = ", item(values, last)), join5(", ", join(transfers, ", "), ", ", saved, ")"));
    replaceRow(values, last, expression);
}

export function emitInvocation(emitter: mut<Body>, ctx: Frame, use: CheckedUse, output: string | null): string {
    const role = use.kind();
    const site = use.node();
    let args = createList<string>();
    let transfers = createList<string>();
    let target = "";
    let setup = "";
    let callee: uint32 | null = null;
    if (role === "ExternalCall") {
        const name = emitter.plan.provider(ctx.program, ctx.options, ctx.id, use);
        if (name === null) return "";
        target = name;
    } else if (role === "ValueCall") {
        target = join3("(", emitArgument(emitter, ctx, use.callee(), use.callableType(), false, true, transfers), ")");
    } else if (role === "MethodCall" && use.endpoint() === "InterfaceEndpoint") {
        const receiver = use.receiver();
        if (receiver === null) return emitter.fail(ctx, site, "Missing interface receiver");
        const holder = emitter.temp();
        setup = join4(holder, " = ",
            emitArgument(emitter, ctx, receiver, ctx.use(receiver).value().type(), use.receiverAccess() === "Owned",
            use.argumentCount() > 0, transfers), ", ");
        target = join3(holder, ".", emitter.plan.slot(use.declaration()));
        appendRow(args, concat(holder, ".value"));
    } else {
        if (role === "Construct" && use.initializer() === null) return "({})";
        callee = emitter.plan.require(use.entry());
        target = emitter.plan.call(ctx.id, use.entry());
        if (role === "MethodCall") {
            const receiver = use.receiver();
            if (receiver !== null && emitter.plan.homes.at(item(emitter.plan.entries, callee).receiverHome).indirect) {
                const place = emitAddress(emitter, ctx, receiver, false, use.receiverPlace() === "Payload");
                if (place.key === null) return emitter.fail(ctx, receiver, "Receiver requires a caller location");
                appendRow(args, place.withSetup(place.base));
                if (emitter.plan.homes.at(item(emitter.plan.entries, callee).receiverHome).dynamic || emitter.plan.homes.at(item(emitter.plan.entries, callee).receiverHome).selector === null) appendRow(args, place.key);
            } else if (receiver !== null) appendRow(args, emitArgument(emitter, ctx, receiver, ctx.use(receiver).value().type(),
                use.receiverAccess() === "Owned", use.argumentCount() !== 0, transfers));
        }
    }
    for (let index: uint32 = 0; index < use.argumentCount(); index += 1) {
        const actual = use.argumentAt(index);
        if (use.argumentAccess(index) !== "MutArgument") {
            const signatureRow = callee === null ? ctx.program.type(use.callableType())
                : ctx.program.type(ctx.program.entry(use.entry()).value().callableType());
            const signature = signatureRow.value();
            const expected = signature.parameterType(index);
            let value = emitArgument(emitter, ctx, actual, expected, use.argumentAccess(index) === "OwnedArgument",
                index + 1 !== use.argumentCount(), transfers);
            if (callee !== null && role === "MethodCall" && use.argumentCount() === 1 && use.argumentAccess(index) === "ReadArgument"
                && emitter.captures === null && emitter.plan.diagnostic === null
                && shareConstant(ctx.program, item(emitter.plan.entries, callee), ctx.use(actual).value(), expected)) {
                const moduleId = item(emitter.plan.entries, ctx.id).module;
                value = editRow(emitter.plan.modules, moduleId).constant(emitter.plan.prefix, value);
            }
            appendRow(args, value);
            continue;
        }
        const home = callee === null ? null : item(item(emitter.plan.entries, callee).homes, index);
        if (home !== null && !emitter.plan.homes.at(home).indirect) {
            appendRow(args, emitter.expression(ctx, actual, null, false));
            continue;
        }
        const address = emitAddress(emitter, ctx, actual, false, use.argumentPlace(index) === "Payload");
        if (address.key === null) return emitter.fail(ctx, actual, "Mutable input has no caller-owned storage");
        appendRow(args, address.withSetup(address.base));
        const selector = home === null || emitter.plan.homes.at(home).dynamic ? null : emitter.plan.homes.at(home).selector;
        if (selector === null) appendRow(args, address.key);
        else if (selector !== address.key) return emitter.fail(ctx, actual, "Inconsistent field location");
    }
    if (output !== null) appendRow(args, output);
    emitHandoff(emitter, args, transfers);
    const call = join4(target, "(", join(args, ", "), ")");
    return setup === "" ? call : join4("(", setup, call, ")");
}
