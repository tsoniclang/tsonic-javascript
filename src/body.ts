import type { OutputModule } from "./procedure.js";
import { Error, type mut, type uint32, move } from "./platform/core.js";
import { unitLength } from "./platform/characters.js";
import { prepare, symbol } from "./release.js";
import { Temporaries } from "./unions.js";
import { item, appendRow, createList, editRow, rowCount, type List } from "./platform/rows.js";
import type { CheckedConstant, CheckedUse, NodeRef, TypeRef } from "@tsonic/host";
import { deferred, taskSource } from "./deferred.js";
import { Construction } from "./construction.js";
import { arrayClass, literal, numeric } from "./numbers.js";
import { input, ungroup, type Plan } from "./plan.js";
import { bindingName, concat, decimal, fieldKey, indent, interior, join, join3, join4, join5, join6, joinReversed, quote, slice } from "./text.js";
import { Place, Alias, emitVariable, emitAddress, emitTake, emitAcquire, emitArgument, emitHandoff, emitInvocation } from "./arguments.js";
import { type PendingResult, emitBindingCleanup, emitProtect, emitStatement, emitReturned } from "./statements.js";
import { concurrent, createShared, upgradeShared } from "./shared.js";
import { Frame } from "./frame.js";

export class Body {
    plan: mut<Plan, Plan>;
    readonly receiver: string;
    private scratch: Temporaries;
    pending: List<string>;
    aliases: List<Alias>;
    depth: uint32;
    keyBuffer: boolean;
    captures: uint32 | null;
    nested: boolean;
    continueLabel: string | null;
    private construction: Construction | null;
    returnHome: uint32;
    ownedResult: boolean;
    regions: List<PendingResult>;

    constructor(Plan: mut<Plan>, id: uint32) {
        this.pending = createList<string>();
        this.aliases = createList<Alias>();
        this.depth = 0;
        this.keyBuffer = false;
        this.captures = null;
        this.nested = false;
        this.continueLabel = null;
        this.construction = null;
        this.regions = createList<PendingResult>();
        this.scratch = new Temporaries(Plan.prefix);
        this.receiver = concat(Plan.prefix, "self");
        this.returnHome = item(Plan.entries, id).result;
        this.ownedResult = Plan.program.type(item(Plan.entries, id).signature).value().resultAccess() === "Value";
        this.plan = Plan;
    }

    fail(this: mut<Body>, ctx: Frame, site: NodeRef, reason: string): string {
        this.plan.refuse("JS_OPERATION", reason, ctx.id, site);
        return "";
    }

    temp(this: mut<Body>): string {
        return this.scratch.next();
    }

    local(this: mut<Body>, ctx: Frame, site: NodeRef): string {
        const nodeRead = ctx.source.value().node(site);
        const node = nodeRead.value();
        const name = ctx.source.value().node(node.children().at(0)).value().name();
        if (this.plan.output(ctx.id).shadows(name)) return join3(this.plan.prefix, "local", decimal(node.span().start()));
        return bindingName(name, concat(this.plan.prefix, "local"), node.span().start());
    }

    selector(this: mut<Body>, ctx: Frame, position: uint32): string {
        const home = this.plan.homes.at(item(item(this.plan.entries, ctx.id).homes, position));
        return home.dynamic || home.selector === null ? join3(this.plan.prefix, "key", decimal(position)) : home.selector;
    }

    private constant(this: mut<Body>, ctx: Frame, site: NodeRef, value: CheckedConstant, storage: TypeRef): string {
        const expression = this.materialize(ctx, site, value);
        return this.plan.unions.adapt(ctx.program, value.type(), storage, expression, this.scratch);
    }

    private materialize(this: mut<Body>, ctx: Frame, site: NodeRef, value: CheckedConstant): string {
        const kind = value.kind();
        if (kind === "Boolean") return value.boolean() ? "true" : "false";
        if (kind === "String") return quote(value.text());
        if (kind === "Absence") return "null";
        if (kind === "Fin") return decimal(value.index());
        if (kind === "FixedArray") {
            let values = createList<string>();
            const elementRead = ctx.program.type(value.type());
            const element = elementRead.value().typeArgument(0);
            for (let i: uint32 = 0; i < value.count(); i += 1) appendRow(values, this.constant(ctx, site, value.at(i), element));
            return this.array(ctx, site, value.type(), values);
        }
        if (kind === "Nominal") {
            const layoutRead = ctx.program.type(value.type());
            const layout = layoutRead.value();
            if (layout.fieldCount() !== value.count()) return this.fail(ctx, site, "Inconsistent constant layout");
            let fields = createList<string>();
            for (let i: uint32 = 0; i < layout.fieldCount(); i += 1) {
                const key = fieldKey(ctx.program.declaration(layout.fieldAt(i)).value().name());
                const field = layout.fieldType(i);
                if (field === null) return this.fail(ctx, site, "Unresolved constant field");
                appendRow(fields, join3(key, ": ", this.constant(ctx, site, value.at(i), field)));
            }
            return join3("({ ", join(fields, ", "), " })");
        }
        return literal(kind, value.high(), value.low());
    }

    private array(this: mut<Body>, ctx: Frame, site: NodeRef, ref: TypeRef, values: List<string> | null): string {
        const typeRead = ctx.program.type(ref);
        const type = typeRead.value();
        const element = ctx.program.type(type.typeArgument(0)).value().kind();
        const count = ctx.program.type(type.typeArgument(1)).value().staticLow();
        const domain = numeric(element);
        const length = decimal(count);
        if (domain !== null) return join5("new ", arrayClass(domain), "(", (values === null ? length : join3("[", join(values, ", "), "]")), ")");
        if (values !== null) return join3("[", join(values, ", "), "]");
        if (element === "Boolean") return join3("new Array(", length, ").fill(false)");
        if (element === "Absence" || element === "Union") {
            const storageRead = ctx.program.type(type.typeArgument(0));
            const storage = storageRead.value();
            if (element === "Absence") return join3("new Array(", length, ").fill(null)");
            for (let i: uint32 = 0; i < storage.alternativeCount(); i += 1) {
                if (ctx.program.type(storage.alternative(i)).value().kind() === "Absence") return join3("new Array(", length, ").fill(null)");
            }
        }
        if (count === 0) return "[]";
        return this.fail(ctx, site, concat("No zero storage for ", element));
    }

    private arrow(this: mut<Body>, ctx: Frame, use: CheckedUse): string {
        const captures = item(this.plan.entries, ctx.id).environment(use.node());
        let inputs = createList<string>();
        let values = createList<string>();
        let releases = createList<string>();
        if (use.captureCount() !== 0 && use.captureGrant(0) === "Owned") {
            const captured = captures;
            if (captured === null) return this.fail(ctx, use.node(), "Missing closure environment");
            let transfers = createList<string>();
            for (let i: uint32 = 0; i < use.captureCount(); i += 1) {
                const release = symbol(ctx.program, this.plan, ctx.id, use.node(), use.captureStorage(i));
                const place = emitAddress(this, ctx, use.captureSite(i), release !== null, false);
                let value = release === null ? place.withSetup(place.read()) : emitTake(this, place);
                if (release !== null && i + 1 < use.captureCount()) {
                    const saved = emitAcquire(this, release);
                    appendRow(transfers, concat(saved, " = void 0"));
                    value = join5("(", saved, " = ", value, ")");
                }
                const slot = item(this.plan.entries, ctx.id).environments.slot(captured, i);
                appendRow(inputs, slot.name);
                appendRow(values, slot.boxed ? join3("[", value, "]") : value);
                if (release !== null) appendRow(releases, concat(join3("if (", slot.read(), " !== void 0) "), join4(release, "(", slot.read(), ");")));
            }
            emitHandoff(this, values, transfers);
        }
        const signatureRead = ctx.program.type(use.type());
        const signature = signatureRead.value();
        const resultType = signature.resultType();
        const nestedFrame = new Frame(ctx.program, ctx.options, ctx.id, item(this.plan.entries, ctx.id).ref, resultType);
        const returnHome = editRow(this.plan.entries, ctx.id).loan(ctx.program, this.plan.homes, use.node());
        let nested = new Body(this.plan, ctx.id);
        nested.depth = this.depth;
        nested.nested = true;
        for (let i: uint32 = 0; i < rowCount(this.aliases); i += 1) appendRow(nested.aliases, item(this.aliases, i));
        nested.captures = captures;
        nested.returnHome = returnHome;
        nested.ownedResult = signature.resultAccess() === "Value";
        const childrenRead = ctx.source.value().node(use.node());
        const children = childrenRead.value().children();
        let args = createList<string>();
        let setup = createList<string>();
        let parameters = createList<string>();
        for (let i: uint32 = 0; i < signature.parameterCount(); i += 1) {
            const binding = children.at(i);
            const name = nested.local(nestedFrame, binding);
            appendRow(args, name);
            if (signature.parameterAccess(i) === "MutArgument") {
                const key = join3(nested.plan.prefix, "argKey", decimal(ctx.source.value().node(binding).value().span().start()));
                appendRow(args, key);
                appendRow(nested.aliases, new Alias(binding, new Place(name, key, "")));
            } else {
                const boxed = item(nested.plan.entries, ctx.id).isBoxed(binding);
                if (boxed) appendRow(setup, join4(name, " = [", name, "];"));
                if (signature.parameterAccess(i) === "OwnedArgument") {
                    const cleanup = emitBindingCleanup(nested, nestedFrame, binding, boxed ? concat(name, "[0]") : name);
                    if (cleanup !== null) appendRow(parameters, cleanup);
                }
            }
        }
        if (nested.plan.homes.at(nested.returnHome).indirect) appendRow(args, concat(nested.plan.prefix, "out"));
        const body = children.at(children.count() - 1);
        const block = ctx.source.value().node(body).value().kind() === "Block";
        const code = block ? emitStatement(nested, nestedFrame, body, "") : emitReturned(nested, nestedFrame, body);
        const lead = nested.preamble(setup);
        let result = code;
        if (rowCount(parameters) !== 0) {
            const content = block ? interior(code, true) : concat("\n    ", emitProtect(nested, 0, join3("return ", code, ";")));
            result = concat(join3("{", lead, "\n    try {"),
                join4(indent(content), "\n    } finally {\n        ", joinReversed(parameters, "\n        "), "\n    }\n}"));
        } else if (block) result = join3("{", lead, slice(code, 1, unitLength(code)));
        else if (lead !== "") result = join5("{", lead, "\n    ", emitProtect(nested, 0, join3("return ", code, ";")), "\n}");
        const arrow = join5("((", join(args, ", "), ") => ", indent(result), ")");
        if (rowCount(inputs) === 0) return arrow;
        const fn = concat(this.plan.prefix, "closure");
        const closure = rowCount(releases) === 0 ? arrow
            : concat(join5("{ const ", fn, " = ", arrow, "; "),
                join6(fn, ".release = () => { ", joinReversed(releases, " "), " }; return ", fn, "; }"));
        return concat(join3("((", join(inputs, ", "), ") => "), join4(closure, ")(", join(values, ", "), ")"));
    }

    expression(this: mut<Body>, ctx: Frame, site: NodeRef, expected: TypeRef | null, observed: boolean): string {
        if (this.plan.diagnostic !== null) return "";
        if (this.depth >= 384) {
            this.plan.refuse("JS_LIMIT", "Expression nesting exceeds the Node emission limit", ctx.id, site);
            return "";
        }
        this.depth += 1;
        const useRead = ctx.use(site);
        const use = useRead.value();
        const role = use.kind();
        if (role === "OperatorUpdate") {
            const update = this.operatorUpdate(ctx, use);
            this.depth -= 1;
            return update;
        }
        const copy = role === "LocalCopy" || role === "ParameterCopy" || role === "ReceiverCopy" || role === "IndexCopy"
            || role === "PayloadCopy" || role === "FieldCopy" || role === "ExplicitCopy" || ((role === "MethodCall" || role === "SourceCall"
                || role === "ValueCall" || role === "ExternalCall" || role === "OperatorCall") && use.copiesResult());
        const capture = item(this.plan.entries, ctx.id).captured(ctx.program, this.captures, site);
        let raw = capture === null ? this.lower(ctx, use, observed) : capture.read();
        if (role === "LocalRead" || role === "LocalCopy" || role === "ParameterRead" || role === "ParameterCopy"
            || role === "FieldRead" || role === "FieldCopy" || role === "IndexRead" || role === "IndexCopy"
            || role === "PayloadRead" || role === "PayloadCopy") {
            raw = this.plan.unions.adapt(ctx.program, use.storageType(), use.type(), raw, this.scratch);
        }
        const result = this.deliver(ctx, use, use.type(), raw, copy, observed, expected);
        this.depth -= 1;
        return result;
    }

    private deliver(this: mut<Body>, ctx: Frame, use: CheckedUse, type: TypeRef, raw: string, copy: boolean, observed: boolean, expected: TypeRef | null): string {
        const site = use.node();
        let value = raw;
        if (copy && this.plan.diagnostic === null) {
            const moduleId = item(this.plan.entries, ctx.id).module;
            let module: mut<OutputModule> = editRow(this.plan.modules, moduleId);
            value = module.copies.emit(ctx.program, this.plan.unions, module.helpers, type, raw, ctx.options.worker);
            const error = module.copies.error;
            if (error !== null) return this.fail(ctx, site, error);
        }
        const supply = use.interfaceDelivery();
        if (supply !== null && this.plan.diagnostic === null) {
            let fields = createList<string>();
            for (let i: uint32 = 0; i < supply.slotCount(); i += 1) {
                const key = this.plan.slot(supply.requirementAt(i));
                appendRow(fields, join3(key, ": ", this.plan.call(ctx.id, supply.implementationAt(i))));
            }
            const drop = symbol(ctx.program, this.plan, ctx.id, site, supply.sourceType());
            appendRow(fields, concat("drop: ", (drop ?? "null")));
            const moduleId = item(this.plan.entries, ctx.id).module;
            const table = editRow(this.plan.modules, moduleId).methods(this.plan.prefix, join(fields, ", "));
            value = join5("({ __proto__: ", table, ", value: ", value, " })");
        }
        if (observed && use.releaseKind() !== null && use.releaseRole() === "Temporary" && this.plan.diagnostic === null) {
            const direct = use.kind() === "Closure" && (use.captureCount() === 0 || use.captureGrant(0) !== "Owned"
                || !item(this.plan.entries, ctx.id).environments.needsRelease(site));
            if (!direct) {
                const drop = symbol(ctx.program, this.plan, ctx.id, site, supply === null ? use.releaseStorage() : supply.interfaceType());
                if (drop !== null) value = join5("(", emitAcquire(this, drop), " = ", value, ")");
            }
        }
        if (expected !== null && ctx.program.type(expected).value().kind() === "Union" && this.plan.diagnostic === null) {
            value = this.plan.unions.adapt(ctx.program, supply === null ? type : supply.interfaceType(), expected, value, this.scratch);
        }
        return value;
    }

    private operatorUpdate(this: mut<Body>, ctx: Frame, use: CheckedUse): string {
        const operator = ctx.program.entry(use.entry());
        const callable = ctx.program.type(operator.value().callableType());
        const signature = callable.value();
        const operandRead = ctx.use(use.argumentAt(0));
        const operand = operandRead.value();
        const address = emitAddress(this, ctx, operand.node(), true, use.updatePlace() === "Payload");
        const target = address.read();
        const drop = use.releaseKind() !== null && use.releaseRole() === "Overwrite"
            ? symbol(ctx.program, this.plan, ctx.id, use.node(), use.releaseStorage()) : null;
        const prior = drop === null ? null : this.temp();
        const left = this.deliver(ctx, operand, operand.type(), prior ?? target, false, true, signature.parameterType(0));
        const right = this.expression(ctx, use.argumentAt(1), signature.parameterType(1), true);
        const call = join6(this.plan.call(ctx.id, use.entry()), "(", left, ", ", right, ")");
        const value = this.deliver(ctx, use, signature.resultType(), call, use.copiesResult(), false, operand.type());
        if (prior === null || drop === null) return address.withSetup(join3(target, " = ", value));

        // A failing operand or operator leaves the installed owner intact.
        const next = this.temp();
        return concat(concat(join4("(", address.setup, prior, " = "), join5(target, ", ", next, " = ", value)),
                concat(join4(", ", drop, "(", prior), join5("), ", target, " = ", next, ")")));
    }

    private lower(this: mut<Body>, ctx: Frame, use: CheckedUse, observed: boolean): string {
        const role = use.kind();
        const site = use.node();
        const nodeRead = ctx.source.value().node(site);
        const node = nodeRead.value();
        const children = node.children();
        if (role === "True") return "true";
        if (role === "False") return "false";
        if (role === "Absence") return "null";
        if (role === "String") return quote(node.stringValue());
        if (role === "Numeric") {
            const kind = numeric(ctx.program.type(use.type()).value().kind());
            if (kind === null) throw new Error("Missing numeric domain");
            return literal(kind, use.literalHigh(), use.literalLow());
        }
        if (role === "StaticRead" || role === "Comptime" || role === "ConstantRead") return this.constant(ctx, site, use.constant(), use.type());
        if (role === "LocalRead" || role === "LocalCopy" || role === "LocalPlace" || role === "ParameterRead"
            || role === "ParameterPlace" || role === "ParameterCopy" || role === "Receiver" || role === "ReceiverCopy") {
            return emitVariable(this, ctx, use).read();
        }
        if (role === "FieldRead" || role === "FieldPlace" || role === "FieldCopy" || role === "IndexRead"
            || role === "IndexPlace" || role === "IndexCopy" || role === "PayloadCopy" || role === "PayloadRead" || role === "PayloadPlace") {
            const place = emitAddress(this, ctx, site, false, false);
            return place.withSetup(place.read());
        }
        if (role === "Discard") {
            const source = children.at(0);
            const originRead = ungroup(ctx.program, item(this.plan.entries, ctx.id), source);
            const origin = originRead.value();
            if (origin.releaseKind() === null || origin.releaseRole() !== "Temporary") return this.expression(ctx, source, null, true);
            const value = this.expression(ctx, source, null, false);
            const drop = symbol(ctx.program, this.plan, ctx.id, source, origin.releaseStorage());
            return drop === null ? value : join4(drop, "(", value, ")");
        }
        if (role === "Group" || role === "LiteralSign") return this.expression(ctx, children.at(0), null, observed);
        if (role === "CheckOverflow") return this.expression(ctx, children.at(1), null, observed);
        if (role === "Unsafe") {
            const target = ungroup(ctx.program, item(this.plan.entries, ctx.id), children.at(1));
            const arrowRead = ctx.source.value().node(target.value().node());
            const arrow = arrowRead.value().children();
            return this.expression(ctx, arrow.at(arrow.count() - 1), null, observed);
        }
        if (role === "Await") return join3("(yield ", this.expression(ctx, children.at(0), null, false), ")");
        if (role === "Closure") return this.arrow(ctx, use);
        if (role === "ExplicitMove") {
            const source = use.argumentAt(0);
            if (!prepare(ctx.program, this.plan, ctx.id, site, use.type())) return this.expression(ctx, source, null, false);
            const address = emitAddress(this, ctx, source, true, false);
            return emitTake(this, address);
        }
        if (role === "MoveClosure" || role === "ExplicitCopy") return this.expression(ctx, use.argumentAt(0), null, false);
        if (role === "Not") return join3("(!", this.expression(ctx, children.at(0), null, false), ")");
        if (role === "TypeTest") {
            const arg = use.argumentAt(0);
            const value = this.expression(ctx, arg, null, true);
            const temp = this.temp();
            return this.plan.unions.partition(ctx.program, ctx.use(arg).value().type(), use.matchedType(), use.remainingType(), value, temp);
        }
        if (role === "Conditional") return concat(join3("(", this.expression(ctx, children.at(0), null, false), " ? "),
                join4(this.expression(ctx, children.at(1), use.type(), observed), " : ",
                this.expression(ctx, children.at(2), use.type(), observed), ")"));
        if (role === "Coalesce") {
            const first = children.at(0);
            const left = this.expression(ctx, first, null, observed);
            const right = this.expression(ctx, children.at(1), use.type(), observed);
            const fromRead = ctx.use(first);
            const from = fromRead.value().type();
            if (this.plan.unions.tagged(ctx.program, from) === this.plan.unions.tagged(ctx.program, use.type())) {
                return join5("(", left, " ?? ", right, ")");
            }
            const temp = this.temp();
            const present = this.plan.unions.adapt(ctx.program, use.presentType(), use.type(), temp, this.scratch);
            return concat(join5("(", temp, " = ", left, ", "), join6(temp, " === null ? ", right, " : ", present, ")"));
        }
        if (role === "AndThen" || role === "OrElse" || role === "Equal" || role === "NotEqual") {
            const op = role === "AndThen" ? "&&" : role === "OrElse" ? "||" : role === "Equal" ? "===" : "!==";
            return concat(join3("(", this.expression(ctx, children.at(0), null, true), " "),
                join4(op, " ", this.expression(ctx, children.at(1), null, true), ")"));
        }
        if (role === "Arithmetic") {
            const left = this.expression(ctx, children.at(0), null, false);
            const right = children.count() === 2 ? this.expression(ctx, children.at(1), null, false) : null;
            const location = this.plan.faultSite(ctx.id, site, use.operator());
            return this.plan.output(ctx.id).helpers.arithmetic(use.operandDomain(), use.operator(), use.arithmeticPolicy(), left, right, location);
        }
        if (role === "Compound") {
            const address = emitAddress(this, ctx, children.at(0), true, use.updatePlace() === "Payload");
            const left = address.read();
            const right = this.expression(ctx, children.at(1), null, false);
            const location = this.plan.faultSite(ctx.id, site, use.operator());
            const result = this.plan.output(ctx.id).helpers.arithmetic(use.operandDomain(), use.operator(), use.arithmeticPolicy(), left, right, location);
            return address.withSetup(join3(left, " = ", result));
        }
        if (role === "InitializeField" || role === "ReplaceField" || role === "ConditionalFieldWrite"
            || role === "InitializeLocal" || role === "ReplaceLocal" || role === "ConditionalLocalWrite"
            || role === "ReplacePayload" || role === "InitializeParameter" || role === "ReplaceParameter" || role === "ConditionalParameterWrite" || role === "ReplaceIndex") {
            const destinationRead = ungroup(ctx.program, item(this.plan.entries, ctx.id), children.at(0));
            const destination = destinationRead.value();
            const storage = destination.storageType();
            if (destination.kind() === "FieldPlace" && destination.fieldInstallation() === "Mut") {
                const grantId = this.plan.grant(destination.declaration());
                const grant = this.plan.homes.at(grantId);
                if (grant.indirect) {
                    const dynamic = grant.dynamic || grant.selector === null;
                    const target = emitAddress(this, ctx, children.at(0), dynamic, false);
                    const origin = emitAddress(this, ctx, children.at(1), false, true);
                    if (origin.key === null) return this.fail(ctx, site, "Missing address for mutable view field");
                    const field = ctx.program.declaration(destination.declaration()).value().name();
                    const select = dynamic ? join6(", ", target.base, "[", quote(concat(this.plan.prefix, field)), "] = ", origin.key) : "";
                    return concat(join4("(", target.setup, origin.setup, target.read()), join4(" = ", origin.base, select, ")"));
                }
            }
            const duty = use.releaseKind() === null ? "" : use.releaseRole();
            const release = duty === "Overwrite" || role === "ConditionalFieldWrite"
                ? symbol(ctx.program, this.plan, ctx.id, site, storage) : null;
            const address = emitAddress(this, ctx, children.at(0), release !== null, false);
            const value = this.expression(ctx, children.at(1), storage, false);
            let installed = "";
            if (duty === "Installation" && this.construction !== null) {
                const owner = ctx.entry.value().containingType();
                if (owner === null) return this.fail(ctx, site, "Missing installation owner");
                installed = this.construction.record(ctx.program.type(owner).value(), destination);
            }
            const target = address.read();
            if (release !== null) {
                const next = this.temp();
                const start = join6("(", address.setup, next, " = ", value, ", ");
                const replace = concat(join3(release, "(", target), join4("), ", target, " = ", next));
                if (duty === "Installation" && role === "ConditionalFieldWrite") {
                    const key = quote(ctx.program.declaration(destination.declaration()).value().name());
                    const present = concat(join3("Object.hasOwn(", address.base, ", "), join4(key, ") && ", target, " !== void 0"));
                    return concat(join5(start, present, " ? (", replace, ") : ("), join5(target, " = ", next, installed, "))"));
                }
                return join5(start, target, " !== void 0 && ", replace, ")");
            }
            const assignment = address.withSetup(join3(target, " = ", value));
            return installed === "" ? assignment : join4("(", assignment, installed, ")");
        }
        if (role === "Convert") {
            const arg = use.argumentAt(0);
            const from = numeric(ctx.program.type(ctx.use(arg).value().type()).value().kind());
            const to = numeric(ctx.program.type(use.type()).value().kind());
            if (from === null || to === null) return this.fail(ctx, site, "Missing numeric conversion domain");
            const raw = this.expression(ctx, arg, null, false);
            const location = this.plan.faultSite(ctx.id, site, "Convert");
            return this.plan.output(ctx.id).helpers.convert(from, to, use.conversionRule(), use.arithmeticPolicy(), raw, location);
        }
        if (role === "SourceCall" || role === "MethodCall" || role === "ValueCall" || role === "ExternalCall") {
            const result = emitAddress(this, ctx, site, false, false);
            return result.withSetup(result.read());
        }
        if (role === "Construct" || role === "OperatorCall") return emitInvocation(this, ctx, use, null);
        if (role === "FunctionValue") return this.plan.call(ctx.id, use.entry());
        if (role === "ExternalValue") return this.plan.provider(ctx.program, ctx.options, ctx.id, use) ?? "";
        if (role === "FinFrom") {
            const typeRead = ctx.program.type(use.type());
            const type = typeRead.value();
            for (let i: uint32 = 0; i < type.alternativeCount(); i += 1) {
                const boundRead = ctx.program.type(type.alternative(i));
                const bound = boundRead.value();
                if (bound.kind() !== "Fin") continue;
                const extent = ctx.program.type(bound.typeArgument(0)).value().staticLow();
                const index = this.temp();
                return concat(join5("(", index, " = ", this.expression(ctx, use.argumentAt(0), null, false), ", "),
                join6(index, " < ", decimal(extent), " ? ", index, " : null)"));
            }
            return this.fail(ctx, site, "Missing finite index extent");
        }
        if (role === "FixedArrayZero") return this.array(ctx, site, use.type(), null);
        if (role === "FixedArrayElements") {
            let elements = createList<string>();
            const elementRead = ctx.program.type(use.type());
            const element = elementRead.value().typeArgument(0);
            let transfers = createList<string>();
            for (let i: uint32 = 0; i < use.argumentCount(); i += 1) {
                appendRow(elements, emitArgument(this, ctx, use.argumentAt(i), element, true, i + 1 < use.argumentCount(), transfers));
            }
            emitHandoff(this, elements, transfers);
            return this.array(ctx, site, use.type(), elements);
        }
        if (role === "ResourceBuild") {
            const typeRead = ctx.program.type(use.type());
            const type = typeRead.value();
            if (type.kind() === "Error") return join3("new Error(", this.expression(ctx, use.argumentAt(0), null, false), ")");
            const storage = type.typeArgument(0);
            const value = this.expression(ctx, use.argumentAt(0), storage, false);
            if (type.kind() === "Mutex") {
                return this.plan.mutex(ctx.id, site, storage, "create", value);
            }
            if (type.kind() === "Shared") return createShared(ctx.program, ctx.options.worker, this.plan.output(ctx.id), storage, value);
            if (type.kind() === "Atomic") {
                const domain = ctx.program.type(storage).value().kind();
                const scalar = numeric(domain);
                if (scalar === null && domain !== "Boolean") return this.fail(ctx, site, "Invalid atomic domain");
                const name = scalar === null ? "Uint8Array" : arrayClass(scalar);
                const create = this.plan.output(ctx.id).helpers.define(concat("atomic", domain), "initial",
                    join5("    const cell = new ", name, "(new SharedArrayBuffer(", name,
                ".BYTES_PER_ELEMENT));\n    Atomics.store(cell, 0, initial);\n    return cell;"));
                return join4(create, "(", value, ")");
            }
            return this.fail(ctx, site, concat("Missing construction provider for ", type.kind()));
        }
        if (role === "ResourceCall") {
            const baseRead = ctx.source.value().node(use.callee());
            const children = baseRead.value().children();
            const base = children.at(0);
            const handle = this.expression(ctx, base, null, true);
            const operation = use.resourceOperation();
            if (operation === "Weaken") return handle;
            if (operation === "Upgrade") {
                const weak = ctx.use(base).value().type();
                const shared = concurrent(ctx.program, ctx.options.worker, ctx.program.type(weak).value().typeArgument(0));
                return upgradeShared(this.plan.output(ctx.id), shared, handle);
            }
            if (operation === "Load") {
                const read = join3("Atomics.load(", handle, ", 0)");
                return ctx.program.type(use.type()).value().kind() === "Boolean" ? join3("(", read, " !== 0)") : read;
            }
            if (operation === "Store") return join5("(void Atomics.store(", handle, ", 0, ", this.expression(ctx, use.argumentAt(0), null, false), "))");
            return this.plan.mutex(ctx.id, site,
                ctx.program.type(use.type()).value().typeArgument(0), "acquire", handle);
        }
        return this.fail(ctx, site, concat("Unsupported expression ", role));
    }

    private preamble(this: mut<Body>, setup: mut<List<string>>): string {
        if (this.keyBuffer) appendRow(setup, join3("const ", this.plan.prefix, "keys = [];"));
        const declaration = this.scratch.declaration();
        if (declaration !== "") appendRow(setup, declaration);
        return rowCount(setup) === 0 ? "" : concat("\n    ", join(setup, "\n    "));
    }

    render(this: mut<Body>, ctx: Frame): string {
        const entry = ctx.entry.value();
        const mode = ctx.program.declaration(item(this.plan.entries, ctx.id).declaration).value().functionKind();
        let args = createList<string>();
        let setup = createList<string>();
        if (item(this.plan.entries, ctx.id).receiver) {
            appendRow(args, this.receiver);
            const home = this.plan.homes.at(item(this.plan.entries, ctx.id).receiverHome);
            if (home.indirect && (home.dynamic || home.selector === null)) appendRow(args, concat(this.plan.prefix, "receiverKey"));
        }
        if (item(this.plan.entries, ctx.id).constructorBody) {
            const owner = entry.containingType();
            if (owner === null) return this.fail(ctx, entry.functionNode(), "Missing constructor class");
            const layoutRead = ctx.program.type(owner);
            const layout = layoutRead.value();
            let initial = "{}";
            for (let i: uint32 = 0; i < layout.fieldCount(); i += 1) {
                if (ctx.program.declaration(layout.fieldAt(i)).value().name() === "__proto__") initial = '{ ["__proto__"]: void 0 }';
            }
            appendRow(setup, join5("const ", this.receiver, " = ", initial, ";"));
            const drop = symbol(ctx.program, this.plan, ctx.id, entry.functionNode(), owner);
            if (drop !== null) {
                let construction = new Construction(this.plan.prefix, this.receiver, drop);
                for (let i: uint32 = 0; i < layout.fieldCount(); i += 1) {
                    const fieldRead = ctx.program.declaration(layout.fieldAt(i));
                    const field = fieldRead.value();
                    const storage = layout.fieldType(i);
                    const release = storage !== null && field.fieldAccess() === "Value"
                        ? symbol(ctx.program, this.plan, ctx.id, entry.functionNode(), storage) : null;
                    construction.add(field.name(), release);
                }
                this.construction = move(construction);
            }
        }
        for (let i: uint32 = 0; i < rowCount(item(this.plan.entries, ctx.id).parameters); i += 1) {
            const name = input(this.plan, item(this.plan.entries, ctx.id), i);
            const home = this.plan.homes.at(item(item(this.plan.entries, ctx.id).homes, i));
            appendRow(args, name);
            if (home.indirect && (home.dynamic || home.selector === null)) appendRow(args, this.selector(ctx, i));
            if (item(this.plan.entries, ctx.id).boxedParameter(i)) appendRow(setup, join4(name, " = [", name, "];"));
        }
        const result = this.plan.homes.at(item(this.plan.entries, ctx.id).result);
        if (result.indirect && (result.dynamic || result.selector === null)) appendRow(args, concat(this.plan.prefix, "out"));
        let body = emitStatement(this, ctx, entry.body(), "");
        if (this.construction !== null) body = this.construction.protect(body, setup);
        const lead = this.preamble(setup);
        const tail = item(this.plan.entries, ctx.id).constructorBody ? join3("    return ", this.receiver, ";\n") : "";
        const content = join5("{", lead, interior(body, false), tail, "}");
        const parameters = join(args, ", ");
        if (mode === "Ordinary") return join6("function ", item(this.plan.entries, ctx.id).name, "(", parameters, ") ", content);
        const frame = concat(this.plan.prefix, "frame");
        if (mode === "Generator") return deferred(item(this.plan.entries, ctx.id).name, parameters, content, frame, null, null);
        const release = symbol(ctx.program, this.plan, ctx.id, entry.functionNode(), ctx.result);
        const start = this.plan.output(ctx.id).helpers.define("startTask", "frame, release", taskSource());
        return deferred(item(this.plan.entries, ctx.id).name, parameters, content, frame, start, release);
    }
}
