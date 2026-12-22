import type { OutputModule } from "./procedure.js";
import { type ImplicitlyCopyable, Error, type borrow, type mut, type origins, type uint32, move } from "./platform/core.js";
import { unitLength } from "./platform/characters.js";
import { prepare, symbol } from "./release.js";
import { Temporaries } from "./unions.js";
import { item, appendRow, createList, editRow, popRow, replaceRow, rowCount, type List } from "./platform/rows.js";
import type { CheckedConstant, CheckedProgram, CheckedUse, CheckedEntry, EntryRef, NodeRef, Read, SourceUnit, TypeRef } from "@tsonic/host";
import { deferred, taskSource } from "./deferred.js";
import { Construction } from "./construction.js";
import { parameter, resultHome, taggedPayload } from "./locations.js";
import { arrayClass, literal, numeric } from "./numbers.js";
import type { NodeESM } from "./project.js";
import { input, ungroup, type Plan } from "./plan.js";
import { bindingName, concat, decimal, indent, interior, join, join3, join4, join5, join6, joinReversed, quote, slice } from "./text.js";

// A compile-time description only. No runtime accessor object or delayed writeback.
class Place implements ImplicitlyCopyable {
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

class Alias implements ImplicitlyCopyable {
    readonly binding: NodeRef;
    readonly place: Place;

    constructor(NodeRef: NodeRef, place: Place) {
        this.binding = NodeRef;
        this.place = place;
    }
}

class Initializer {
    readonly text: string;
    readonly inline: boolean;

    constructor(text: string, inline: boolean) {
        this.text = text;
        this.inline = inline;
    }
}

class PendingResult {
    value: string | null;
    release: string | null;

    constructor() {
        this.value = null;
        this.release = null;
    }
}

// The checked inputs stay live independently of the mutable output plan.
export class Frame {
    readonly program: borrow<CheckedProgram, CheckedProgram>;
    readonly options: borrow<NodeESM, NodeESM>;
    readonly id: uint32;
    readonly entry: origins<Read<CheckedEntry>, CheckedProgram>;
    readonly source: origins<Read<SourceUnit>, CheckedProgram>;
    readonly result: TypeRef;

    constructor(CheckedProgram: CheckedProgram, NodeESM: NodeESM, id: uint32, ref: EntryRef, TypeRef: TypeRef) {
        this.program = CheckedProgram;
        this.options = NodeESM;
        this.id = id;
        this.entry = CheckedProgram.entry(ref);
        const declaration = CheckedProgram.declaration(this.entry.value().declaration());
        this.source = CheckedProgram.source(declaration.value().module());
        this.result = TypeRef;
    }

    use(site: NodeRef): origins<Read<CheckedUse>, this> {
        return this.program.use(site, this.entry.value().context());
    }
}

export class Body {
    private plan: mut<Plan, Plan>;
    private readonly receiver: string;
    private scratch: Temporaries;
    private pending: List<string>;
    private aliases: List<Alias>;
    private depth: uint32;
    private keyBuffer: boolean;
    private captures: uint32 | null;
    private nested: boolean;
    private continueLabel: string | null;
    private construction: Construction | null;
    private returnHome: uint32;
    private ownedResult: boolean;
    private regions: List<PendingResult>;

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

    private fail(this: mut<Body>, ctx: Frame, site: NodeRef, reason: string): string {
        this.plan.refuse("JS_OPERATION", reason, ctx.id, site);
        return "";
    }

    private temp(this: mut<Body>): string {
        return this.scratch.next();
    }

    private local(this: mut<Body>, ctx: Frame, site: NodeRef): string {
        const nodeRead = ctx.source.value().node(site);
        const node = nodeRead.value();
        const name = ctx.source.value().node(node.children().at(0)).value().name();
        if (this.plan.output(ctx.id).shadows(name)) return join3(this.plan.prefix, "local", decimal(node.span().start()));
        return bindingName(name, concat(this.plan.prefix, "local"), node.span().start());
    }

    private selector(this: mut<Body>, ctx: Frame, position: uint32): string {
        const home = this.plan.homes.at(item(item(this.plan.entries, ctx.id).homes, position));
        return home.dynamic || home.selector === null ? join3(this.plan.prefix, "key", decimal(position)) : home.selector;
    }

    private variable(this: mut<Body>, ctx: Frame, use: CheckedUse): Place {
        const role = use.kind();
        if (role === "Receiver" || role === "ReceiverCopy") {
            const home = this.plan.homes.at(item(this.plan.entries, ctx.id).receiverHome);
            const selector = home.dynamic || home.selector === null ? concat(this.plan.prefix, "receiverKey") : home.selector;
            return new Place(this.receiver, home.indirect ? selector : null, "");
        }
        if (role === "ParameterRead" || role === "ParameterPlace" || role === "ParameterCopy") {
            const position = parameter(use);
            const name = input(this.plan, item(this.plan.entries, ctx.id), position);
            if (this.plan.homes.at(item(item(this.plan.entries, ctx.id).homes, position)).indirect) return new Place(name, this.selector(ctx, position), "");
            return new Place(name, item(this.plan.entries, ctx.id).boxedParameter(position) ? "0" : null, "");
        }
        const binding = use.local();
        for (let i: uint32 = 0; i < rowCount(this.aliases); i += 1) {
            const alias = item(this.aliases, i);
            if (alias.binding.same(binding)) return alias.place;
        }
        return new Place(this.local(ctx, binding), item(this.plan.entries, ctx.id).isBoxed(binding) ? "0" : null, "");
    }

    private address(this: mut<Body>, ctx: Frame, site: NodeRef, repeat: boolean, payload: boolean): Place {
        const useRead = ungroup(ctx.program, item(this.plan.entries, ctx.id), site);
        const use = useRead.value();
        if (payload && taggedPayload(this.plan, use)) {
            const container = this.address(ctx, site, false, false);
            if (!repeat) return new Place(container.read(), quote("value"), container.setup);
            const temp = this.temp();
            return new Place(temp, quote("value"), join5(container.setup, temp, " = ", container.read(), ", "));
        }
        const captured = item(this.plan.entries, ctx.id).captured(ctx.program, this.captures, site);
        if (captured !== null) return new Place(captured.name, captured.boxed ? "0" : null, "");
        const role = use.kind();
        const childrenRead = ctx.source.value().node(use.node());
        const children = childrenRead.value().children();
        if (role === "SourceCall" || role === "MethodCall" || role === "ValueCall" || role === "ExternalCall") {
            const result = resultHome(this.plan, use);
            if (result === null || !this.plan.homes.at(result).indirect) return new Place(this.invocation(ctx, use, null), null, "");
            const selector = this.plan.homes.at(result).selector;
            if (!this.plan.homes.at(result).dynamic && selector !== null) return new Place(this.invocation(ctx, use, null), selector, "");
            this.keyBuffer = true;
            const buffer = concat(this.plan.prefix, "keys");
            const base = this.temp();
            const key = this.temp();
            return new Place(base, key, concat(join4(base, " = ", this.invocation(ctx, use, buffer), ", "), join4(key, " = ", buffer, "[0], ")));
        }
        if (role === "Conditional") {
            const condition = this.expression(ctx, children.at(0), null, false);
            const first = this.address(ctx, children.at(1), false, payload);
            const second = this.address(ctx, children.at(2), false, payload);
            if (first.key === null ? second.key === null : second.key !== null && first.key === second.key) {
                const base = concat(join3("(", condition, " ? "),
                join4(first.withSetup(first.base), " : ", second.withSetup(second.base), ")"));
                return new Place(base, first.key, "");
            }
            if (first.key === null || second.key === null) return new Place(this.fail(ctx, site, "Incompatible conditional places"), null, "");
            const base = this.temp();
            const key = this.temp();
            const choose = concat(concat(join5(condition, " ? (", first.setup, base, " = "), join5(first.base, ", ", key, " = ", first.key)),
                concat(join5(") : (", second.setup, base, " = ", second.base), join5(", ", key, " = ", second.key, ")")));
            return new Place(base, key, join3("(", choose, "), "));
        }
        if (role === "FieldRead" || role === "FieldPlace" || role === "FieldCopy") {
            const base = this.expression(ctx, children.at(0), null, true);
            const field = ctx.program.declaration(use.declaration()).value().name();
            const key = quote(field);
            if (use.fieldAccess() === "Mut" && (role !== "FieldPlace" || use.fieldInstallation() === "Value")) {
                const grantId = this.plan.grant(use.declaration());
                const grant = this.plan.homes.at(grantId);
                if (grant.indirect) {
                    const fixed = grant.selector;
                    const dynamic = grant.dynamic || fixed === null;
                    const holder = repeat || dynamic ? this.temp() : base;
                    const selector = dynamic ? join4(holder, "[", quote(concat(this.plan.prefix, field)), "]") : fixed;
                    return new Place(join4(holder, "[", key, "]"), selector, holder === base ? "" : join4(holder, " = ", base, ", "));
                }
            }
            if (!repeat) return new Place(base, key, "");
            const temp = this.temp();
            return new Place(temp, key, join4(temp, " = ", base, ", "));
        }
        if (role === "PayloadRead" || role === "PayloadCopy" || role === "PayloadPlace") {
            const base = this.expression(ctx, children.at(0), null, true);
            if (!repeat) return new Place(base, quote("value"), "");
            const temp = this.temp();
            return new Place(temp, quote("value"), join4(temp, " = ", base, ", "));
        }
        if (role === "IndexRead" || role === "IndexPlace" || role === "IndexCopy") {
            const base = this.expression(ctx, children.at(0), null, true);
            const index = this.expression(ctx, children.at(1), null, false);
            const dynamic = use.indexMode() === "Dynamic";
            if (!repeat && !dynamic) return new Place(base, index, "");
            const holder = this.temp();
            const offset = this.temp();
            let checked = index;
            if (dynamic) {
                const verify = this.plan.output(ctx.id).helpers.define("index", "array, index",
                    "    if (!(index >= 0 && index < array.length)) throw new RangeError(\"Bounds\");\n    return index;");
                checked = join6(verify, "(", holder, ", ", index, ")");
            }
            return new Place(holder, offset, concat(join4(holder, " = ", base, ", "), join4(offset, " = ", checked, ", ")));
        }
        if (role === "ParameterRead" || role === "ParameterPlace" || role === "ParameterCopy"
            || role === "LocalRead" || role === "LocalCopy" || role === "LocalPlace" || role === "Receiver") {
            return this.variable(ctx, use);
        }
        return new Place(this.fail(ctx, site, concat("Cannot address ", role)), null, "");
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
                const key = quote(ctx.program.declaration(layout.fieldAt(i)).value().name());
                const field = layout.fieldType(i);
                if (field === null) return this.fail(ctx, site, "Unresolved constant field");
                appendRow(fields, join4("[", key, "]: ", this.constant(ctx, site, value.at(i), field)));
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

    private take(this: mut<Body>, origin: Place): string {
        const saved = this.temp();
        return concat(join5("(", origin.setup, saved, " = ", origin.read()),
                join5(", ", origin.read(), " = void 0, ", saved, ")"));
    }

    private acquire(this: mut<Body>, release: string): string {
        const slot = this.temp();
        appendRow(this.pending, concat(join4("if (", slot, " !== void 0) { ", release), join5("(", slot, "); ", slot, " = void 0; }")));
        return slot;
    }

    private argument(this: mut<Body>, ctx: Frame, site: NodeRef, type: TypeRef, owned: boolean, later: boolean, transfers: mut<List<string>>): string {
        const value = this.expression(ctx, site, type, !owned);
        if (!owned || !later) return value;
        const drop = symbol(ctx.program, this.plan, ctx.id, site, type);
        if (drop === null) return value;
        const slot = this.acquire(drop);
        appendRow(transfers, concat(slot, " = void 0"));
        return join5("(", slot, " = ", value, ")");
    }

    private handoff(this: mut<Body>, values: mut<List<string>>, transfers: List<string>): void {
        if (rowCount(transfers) === 0) return;
        // No owner leaves the preparation scope until the final operand succeeds.
        const last = rowCount(values) - 1;
        const saved = this.temp();
        const expression = concat(join4("(", saved, " = ", item(values, last)), join5(", ", join(transfers, ", "), ", ", saved, ")"));
        replaceRow(values, last, expression);
    }

    private invocation(this: mut<Body>, ctx: Frame, use: CheckedUse, output: string | null): string {
        const role = use.kind();
        const site = use.node();
        let args = createList<string>();
        let transfers = createList<string>();
        let target = "";
        let setup = "";
        let callee: uint32 | null = null;
        if (role === "ExternalCall") {
            const name = this.plan.provider(ctx.program, ctx.options, ctx.id, use);
            if (name === null) return "";
            target = name;
        } else if (role === "ValueCall") {
            target = join3("(", this.argument(ctx, use.callee(), use.callableType(), false, true, transfers), ")");
        } else if (role === "MethodCall" && use.endpoint() === "InterfaceEndpoint") {
            const receiver = use.receiver();
            if (receiver === null) return this.fail(ctx, site, "Missing interface receiver");
            const holder = this.temp();
            setup = join4(holder, " = ",
                this.argument(ctx, receiver, ctx.use(receiver).value().type(), use.receiverAccess() === "Owned",
                use.argumentCount() > 0, transfers), ", ");
            target = join3(holder, ".", this.plan.slot(use.declaration()));
            appendRow(args, concat(holder, ".value"));
        } else {
            if (role === "Construct" && use.initializer() === null) return "({})";
            callee = this.plan.require(use.entry());
            target = this.plan.call(ctx.id, use.entry());
            if (role === "MethodCall") {
                const receiver = use.receiver();
                if (receiver !== null && this.plan.homes.at(item(this.plan.entries, callee).receiverHome).indirect) {
                    const place = this.address(ctx, receiver, false, use.receiverPlace() === "Payload");
                    if (place.key === null) return this.fail(ctx, receiver, "Receiver requires a caller location");
                    appendRow(args, place.withSetup(place.base));
                    if (this.plan.homes.at(item(this.plan.entries, callee).receiverHome).dynamic || this.plan.homes.at(item(this.plan.entries, callee).receiverHome).selector === null) appendRow(args, place.key);
                } else if (receiver !== null) appendRow(args, this.argument(ctx, receiver, ctx.use(receiver).value().type(),
                    use.receiverAccess() === "Owned", use.argumentCount() !== 0, transfers));
            }
        }
        for (let index: uint32 = 0; index < use.argumentCount(); index += 1) {
            const actual = use.argumentAt(index);
            if (use.argumentAccess(index) !== "MutArgument") {
                const signatureRow = callee === null ? ctx.program.type(use.callableType())
                    : ctx.program.type(ctx.program.entry(use.entry()).value().callableType());
                const signature = signatureRow.value();
                appendRow(args, this.argument(ctx, actual, signature.parameterType(index), use.argumentAccess(index) === "OwnedArgument",
                    index + 1 !== use.argumentCount(), transfers));
                continue;
            }
            const home = callee === null ? null : item(item(this.plan.entries, callee).homes, index);
            if (home !== null && !this.plan.homes.at(home).indirect) {
                appendRow(args, this.expression(ctx, actual, null, false));
                continue;
            }
            const address = this.address(ctx, actual, false, use.argumentPlace(index) === "Payload");
            if (address.key === null) return this.fail(ctx, actual, "Mutable input has no caller-owned storage");
            appendRow(args, address.withSetup(address.base));
            const selector = home === null || this.plan.homes.at(home).dynamic ? null : this.plan.homes.at(home).selector;
            if (selector === null) appendRow(args, address.key);
            else if (selector !== address.key) return this.fail(ctx, actual, "Inconsistent field location");
        }
        if (output !== null) appendRow(args, output);
        this.handoff(args, transfers);
        const call = join4(target, "(", join(args, ", "), ")");
        return setup === "" ? call : join4("(", setup, call, ")");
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
                const place = this.address(ctx, use.captureSite(i), release !== null, false);
                let value = release === null ? place.withSetup(place.read()) : this.take(place);
                if (release !== null && i + 1 < use.captureCount()) {
                    const saved = this.acquire(release);
                    appendRow(transfers, concat(saved, " = void 0"));
                    value = join5("(", saved, " = ", value, ")");
                }
                const slot = item(this.plan.entries, ctx.id).environments.slot(captured, i);
                appendRow(inputs, slot.name);
                appendRow(values, slot.boxed ? join3("[", value, "]") : value);
                if (release !== null) appendRow(releases, concat(join3("if (", slot.read(), " !== void 0) "), join4(release, "(", slot.read(), ");")));
            }
            this.handoff(values, transfers);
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
                    const cleanup = nested.bindingCleanup(nestedFrame, binding, boxed ? concat(name, "[0]") : name);
                    if (cleanup !== null) appendRow(parameters, cleanup);
                }
            }
        }
        if (nested.plan.homes.at(nested.returnHome).indirect) appendRow(args, concat(nested.plan.prefix, "out"));
        const body = children.at(children.count() - 1);
        const block = ctx.source.value().node(body).value().kind() === "Block";
        const code = block ? nested.statement(nestedFrame, body, "") : nested.returned(nestedFrame, body);
        const lead = nested.preamble(setup);
        let result = code;
        if (rowCount(parameters) !== 0) {
            const content = block ? interior(code, true) : concat("\n    ", nested.protect(0, join3("return ", code, ";")));
            result = concat(join3("{", lead, "\n    try {"),
                join4(indent(content), "\n    } finally {\n        ", joinReversed(parameters, "\n        "), "\n    }\n}"));
        } else if (block) result = join3("{", lead, slice(code, 1, unitLength(code)));
        else if (lead !== "") result = join5("{", lead, "\n    ", nested.protect(0, join3("return ", code, ";")), "\n}");
        const arrow = join5("((", join(args, ", "), ") => ", indent(result), ")");
        if (rowCount(inputs) === 0) return arrow;
        const fn = concat(this.plan.prefix, "closure");
        const closure = rowCount(releases) === 0 ? arrow
            : concat(join5("{ const ", fn, " = ", arrow, "; "),
                join6(fn, ".release = () => { ", joinReversed(releases, " "), " }; return ", fn, "; }"));
        return concat(join3("((", join(inputs, ", "), ") => "), join4(closure, ")(", join(values, ", "), ")"));
    }

    private expression(this: mut<Body>, ctx: Frame, site: NodeRef, expected: TypeRef | null, observed: boolean): string {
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
            value = module.copies.emit(ctx.program, this.plan.unions, module.helpers, type, raw);
            const error = module.copies.error;
            if (error !== null) return this.fail(ctx, site, error);
        }
        const supply = use.interfaceDelivery();
        if (supply !== null && this.plan.diagnostic === null) {
            let fields = createList<string>();
            appendRow(fields, concat("value: ", value));
            for (let i: uint32 = 0; i < supply.slotCount(); i += 1) {
                const key = this.plan.slot(supply.requirementAt(i));
                appendRow(fields, join3(key, ": ", this.plan.call(ctx.id, supply.implementationAt(i))));
            }
            const drop = symbol(ctx.program, this.plan, ctx.id, site, supply.sourceType());
            appendRow(fields, concat("drop: ", (drop ?? "null")));
            value = join3("({ ", join(fields, ", "), " })");
        }
        if (observed && use.releaseKind() !== null && use.releaseRole() === "Temporary" && this.plan.diagnostic === null) {
            const direct = use.kind() === "Closure" && (use.captureCount() === 0 || use.captureGrant(0) !== "Owned"
                || !item(this.plan.entries, ctx.id).environments.needsRelease(site));
            if (!direct) {
                const drop = symbol(ctx.program, this.plan, ctx.id, site, supply === null ? use.releaseStorage() : supply.interfaceType());
                if (drop !== null) value = join5("(", this.acquire(drop), " = ", value, ")");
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
        const address = this.address(ctx, operand.node(), true, use.updatePlace() === "Payload");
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
            return this.variable(ctx, use).read();
        }
        if (role === "FieldRead" || role === "FieldPlace" || role === "FieldCopy" || role === "IndexRead"
            || role === "IndexPlace" || role === "IndexCopy" || role === "PayloadCopy" || role === "PayloadRead" || role === "PayloadPlace") {
            const place = this.address(ctx, site, false, false);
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
            const address = this.address(ctx, source, true, false);
            return this.take(address);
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
            return this.plan.output(ctx.id).helpers.arithmetic(use.operandDomain(), use.operator(), use.arithmeticPolicy(), left, right);
        }
        if (role === "Compound") {
            const address = this.address(ctx, children.at(0), true, use.updatePlace() === "Payload");
            const left = address.read();
            const right = this.expression(ctx, children.at(1), null, false);
            const result = this.plan.output(ctx.id).helpers.arithmetic(use.operandDomain(), use.operator(), use.arithmeticPolicy(), left, right);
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
                    const target = this.address(ctx, children.at(0), dynamic, false);
                    const origin = this.address(ctx, children.at(1), false, true);
                    if (origin.key === null) return this.fail(ctx, site, "Missing address for mutable view field");
                    const field = ctx.program.declaration(destination.declaration()).value().name();
                    const select = dynamic ? join6(", ", target.base, "[", quote(concat(this.plan.prefix, field)), "] = ", origin.key) : "";
                    return concat(join4("(", target.setup, origin.setup, target.read()), join4(" = ", origin.base, select, ")"));
                }
            }
            const duty = use.releaseKind() === null ? "" : use.releaseRole();
            const release = duty === "Overwrite" || role === "ConditionalFieldWrite"
                ? symbol(ctx.program, this.plan, ctx.id, site, storage) : null;
            const address = this.address(ctx, children.at(0), release !== null, false);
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
            return this.plan.output(ctx.id).helpers.convert(from, to, use.conversionRule(), use.arithmeticPolicy(), raw);
        }
        if (role === "SourceCall" || role === "MethodCall" || role === "ValueCall" || role === "ExternalCall") {
            const result = this.address(ctx, site, false, false);
            return result.withSetup(result.read());
        }
        if (role === "Construct" || role === "OperatorCall") return this.invocation(ctx, use, null);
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
                appendRow(elements, this.argument(ctx, use.argumentAt(i), element, true, i + 1 < use.argumentCount(), transfers));
            }
            this.handoff(elements, transfers);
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
            if (type.kind() === "Shared") return join3("({ value: ", value, ", owners: 1n })");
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
                const upgrade = this.plan.output(ctx.id).helpers.define("upgrade", "handle",
                    "    if (handle.owners === 0n) return null;\n    handle.owners += 1n;\n    return handle;");
                return join4(upgrade, "(", handle, ")");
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

    private initializer(this: mut<Body>, ctx: Frame, site: NodeRef): Initializer {
        const useRead = ctx.use(site);
        const use = useRead.value();
        const first = rowCount(this.pending);
        if (use.kind() !== "DeclareLocal" && use.kind() !== "BindLocal") {
            const expression = this.expression(ctx, site, null, false);
            if (rowCount(this.pending) === first) return new Initializer(expression, true);
            return new Initializer(this.protect(first, concat(expression, ";")), false);
        }
        const nodeRead = ctx.source.value().node(site);
        const node = nodeRead.value();
        const children = node.children();
        const name = this.local(ctx, site);
        const boxed = item(this.plan.entries, ctx.id).isBoxed(site);
        if (use.kind() === "DeclareLocal") return new Initializer(join3("let ", name, (boxed ? " = []" : "")), true);
        const source = children.at(children.count() - 1);
        let bindings = name;
        let assignment = "";
        let immutable = node.kind() === "Const" && use.releaseKind() === null;
        const slot = use.localAccess() === "Mut" ? editRow(this.plan.entries, ctx.id).loan(ctx.program, this.plan.homes, site) : null;
        if (slot !== null && this.plan.homes.at(slot).indirect) {
            const location = this.address(ctx, source, false, true);
            if (location.key === null) return new Initializer(this.fail(ctx, source, "Borrowed initializer requires addressable storage"), false);
            const home = this.plan.homes.at(slot);
            const fixed = !home.dynamic && home.selector !== null;
            const key = fixed ? location.key : join3(this.plan.prefix, "slot", decimal(node.span().start()));
            appendRow(this.aliases, new Alias(site, new Place(name, key, "")));
            if (!fixed) bindings = join3(bindings, ", ", key);
            assignment = join4(name, " = ", location.withSetup(location.base), (fixed ? "" : join4(", ", key, " = ", location.key)));
            immutable = true;
        } else {
            const value = this.expression(ctx, source, use.type(), false);
            assignment = join3(name, " = ", (boxed ? join3("[", value, "]") : value));
        }
        if (rowCount(this.pending) > first) {
            return new Initializer(join4("let ", bindings, "; ", this.protect(first, concat(assignment, ";"))), false);
        }
        return new Initializer(concat((immutable ? "const " : "let "), assignment), true);
    }

    private bindingCleanup(this: mut<Body>, ctx: Frame, site: NodeRef, value: string): string | null {
        const useRead = ctx.use(site);
        const use = useRead.value();
        if (use.releaseKind() === null || use.releaseRole() !== "Binding") return null;
        const drop = symbol(ctx.program, this.plan, ctx.id, site, use.releaseStorage());
        return drop === null ? null : concat(join3("if (", value, " !== void 0) "), join4(drop, "(", value, ");"));
    }

    private localCleanup(this: mut<Body>, ctx: Frame, site: NodeRef): string | null {
        const useRead = ctx.use(site);
        const use = useRead.value();
        if (use.kind() !== "BindLocal" && use.kind() !== "DeclareLocal") return null;
        const name = this.local(ctx, site);
        const value = concat(name, item(this.plan.entries, ctx.id).isBoxed(site) ? "[0]" : "");
        return this.bindingCleanup(ctx, site, value);
    }

    private block(this: mut<Body>, ctx: Frame, site: NodeRef, indent: string): string {
        const nodesRead = ctx.source.value().node(site);
        const nodes = nodesRead.value().children();
        let lines = createList<string>();
        appendRow(lines, "{");
        let releases = createList<string>();
        let pad = concat(indent, "    ");
        if (!this.nested && site.same(ctx.entry.value().body())) {
            const functionRow = ctx.source.value().node(ctx.entry.value().functionNode());
            const children = functionRow.value().children();
            let position: uint32 = 0;
            for (let i: uint32 = 0; i <= children.count(); i += 1) {
                const source = i === 0 ? ctx.entry.value().functionNode() : children.at(i - 1);
                if (i !== 0 && ctx.source.value().node(source).value().kind() !== "Parameter") continue;
                let value = this.receiver;
                if (i !== 0) {
                    const proc = item(this.plan.entries, ctx.id);
                    value = concat(input(this.plan, proc, position), proc.boxedParameter(position) ? "[0]" : "");
                    position += 1;
                }
                const cleanup = this.bindingCleanup(ctx, source, value);
                if (cleanup === null) continue;
                appendRow(releases, cleanup);
                appendRow(lines, concat(pad, "try {"));
                pad = concat(pad, "    ");
            }
            if (ctx.program.declaration(item(this.plan.entries, ctx.id).declaration).value().functionKind() === "Generator") appendRow(lines, concat(pad, "yield;"));
        }
        for (let i: uint32 = 0; i < nodes.count() && this.plan.diagnostic === null; i += 1) {
            const child = nodes.at(i);
            appendRow(lines, concat(pad, this.statement(ctx, child, pad)));
            const cleanup = this.localCleanup(ctx, child);
            if (cleanup === null) continue;
            appendRow(releases, cleanup);
            appendRow(lines, concat(pad, "try {"));
            pad = concat(pad, "    ");
        }
        for (let i = rowCount(releases); i > 0; i -= 1) {
            pad = slice(pad, 4, unitLength(pad));
            appendRow(lines, concat(pad, "} finally {"));
            appendRow(lines, join3(pad, "    ", item(releases, i - 1)));
            appendRow(lines, concat(pad, "}"));
        }
        appendRow(lines, concat(indent, "}"));
        return join(lines, "\n");
    }

    private protect(this: mut<Body>, first: uint32, code: string): string {
        if (rowCount(this.pending) === first) return code;
        let actions = createList<string>();
        while (rowCount(this.pending) > first) appendRow(actions, popRow(this.pending));
        return join5("try { ", code, " } finally { ", join(actions, " "), " }");
    }

    private statement(this: mut<Body>, ctx: Frame, site: NodeRef, indent: string): string {
        if (this.depth >= 384) {
            this.plan.refuse("JS_LIMIT", "Statement nesting exceeds the Node emission limit", ctx.id, site);
            return "";
        }
        this.depth += 1;
        const first = rowCount(this.pending);
        const text = this.control(ctx, site, indent);
        this.depth -= 1;
        return this.protect(first, text);
    }

    private returned(this: mut<Body>, ctx: Frame, site: NodeRef): string {
        const indirect = this.plan.homes.at(this.returnHome).indirect;
        if (!indirect) {
            const expression = this.expression(ctx, site, ctx.result, false);
            if (rowCount(this.regions) === 0 || !this.ownedResult) return expression;
            const release = symbol(ctx.program, this.plan, ctx.id, site, ctx.result);
            if (release === null) return expression;
            return join5("(", this.reserve(release), " = ", expression, ")");
        }
        const address = this.address(ctx, site, false, true);
        if (address.key === null) return this.fail(ctx, site, "Mutable result needs a stable home");
        if (!this.plan.homes.at(this.returnHome).dynamic && this.plan.homes.at(this.returnHome).selector !== null) return address.withSetup(address.base);
        const base = this.temp();
        return concat(join6("(", address.setup, base, " = ", address.base, ", "),
                join6(this.plan.prefix, "out[0] = ", address.key, ", ", base, ")"));
    }

    private reserve(this: mut<Body>, release: string): string {
        const last = rowCount(this.regions) - 1;
        const prior = item(this.regions, last).value;
        const name = prior === null ? this.temp() : prior;
        let region: mut<PendingResult> = editRow(this.regions, last);
        region.value = name;
        region.release = release;
        return name;
    }

    private protectedStatement(this: mut<Body>, ctx: Frame, site: NodeRef, indent: string): string {
        const partsRead = ctx.source.value().node(site);
        const parts = partsRead.value().children();
        const final = ctx.source.value().node(parts.at(parts.count() - 1)).value().kind() === "Finally";
        if (final) appendRow(this.regions, new PendingResult());
        let result = concat("try ", this.statement(ctx, parts.at(0), indent));
        for (let i: uint32 = 1; i < parts.count(); i += 1) {
            const clauseRead = ctx.source.value().node(parts.at(i));
            const clause = clauseRead.value();
            const body = clause.children();
            const block = body.at(body.count() - 1);
            if (clause.kind() !== "Finally") {
                result = concat(result, body.count() === 2 ? join3(" catch (", this.local(ctx, body.at(0)), ") ") : " catch ");
                result = concat(result, this.statement(ctx, block, indent));
                continue;
            }
            // A return *from* this finalizer belongs to the enclosing region.
            const current = popRow(this.regions);
            if (current.value === null || current.release === null) {
                result = join3(result, " finally ", this.statement(ctx, block, indent));
                continue;
            }
            const pending = current.value;
            const release = current.release;
            const pad = concat(indent, "    ");
            const inner = concat(pad, "    ");
            let lines = createList<string>();
            appendRow(lines, " finally {");
            appendRow(lines, concat(pad, "try {"));
            appendRow(lines, concat(inner, this.statement(ctx, block, inner)));
            if (rowCount(this.regions) !== 0) appendRow(lines, join5(inner, this.reserve(release), " = ", pending, ";"));
            appendRow(lines, join3(inner, pending, " = void 0;"));
            appendRow(lines, concat(pad, "} finally {"));
            appendRow(lines, join4(inner, "if (", pending, " !== void 0) {"));
            appendRow(lines, join6(inner, "    ", release, "(", pending, ");"));
            appendRow(lines, join4(inner, "    ", pending, " = void 0;"));
            appendRow(lines, concat(inner, "}"));
            appendRow(lines, concat(pad, "}"));
            appendRow(lines, concat(indent, "}"));
            result = concat(result, join(lines, "\n"));
        }
        return result;
    }

    private loop(this: mut<Body>, ctx: Frame, use: CheckedUse, indent: string): string {
        const init = use.loopInitializer();
        const test = use.loopTest();
        const step = use.loopStep();
        const initial = init === null ? new Initializer("", true) : this.initializer(ctx, init);
        const cleanup = init === null ? null : this.localCleanup(ctx, init);
        const outside = !initial.inline || cleanup !== null;
        const first = rowCount(this.pending);
        const condition = test === null ? "" : this.expression(ctx, test, null, false);
        const guard = rowCount(this.pending) === first ? null : this.protect(first, join3("if (!(", condition, ")) break;"));
        const update = step === null ? new Initializer("", true) : this.initializer(ctx, step);
        const pad = join3(indent, (outside ? "    " : ""), (cleanup !== null ? "    " : ""));
        const inside = concat(pad, "    ");
        const prior = this.continueLabel;
        const label = update.inline ? null : join3(this.plan.prefix, "step", decimal(ctx.source.value().node(use.node()).value().span().start()));
        this.continueLabel = label;
        const expanded = guard !== null || label !== null;
        const body = this.statement(ctx, use.loopBody(), expanded ? inside : pad);
        this.continueLabel = prior;
        const check = guard === null ? condition : "";
        const head = ctx.source.value().node(use.node()).value().kind() === "While" ? join3("while (", (check === "" ? "true" : check), ")")
            : concat(join3("for (", (outside ? "" : initial.text), "; "),
                join4(check, "; ", (update.inline ? update.text : ""), ")"));
        let loop = concat(head, " ");
        if (!expanded) loop = concat(loop, body);
        else {
            loop = concat(loop, "{\n");
            if (guard !== null) loop = join4(loop, inside, guard, "\n");
            loop = join5(loop, inside, (label === null ? "" : concat(label, ": ")), body, "\n");
            if (!update.inline) loop = join4(loop, inside, update.text, "\n");
            loop = join3(loop, pad, "}");
        }
        if (!outside) return loop;
        const start = join6("{\n", indent, "    ", initial.text, (initial.inline ? ";" : ""), "\n");
        if (cleanup === null) return join6(start, pad, loop, "\n", indent, "}");
        return concat(concat(join3(start, indent, "    try {\n"), join4(pad, loop, "\n", indent)),
                concat(join4("    } finally {\n", pad, cleanup, "\n"), join4(indent, "    }\n", indent, "}")));
    }

    private control(this: mut<Body>, ctx: Frame, site: NodeRef, indent: string): string {
        const nodeRead = ctx.source.value().node(site);
        const node = nodeRead.value();
        const syntax = node.kind();
        if (syntax === "Block") return this.block(ctx, site, indent);
        const useRead = ctx.use(site);
        const use = useRead.value();
        const role = use.kind();
        const parts = node.children();
        if (role === "Return") {
            if (parts.count() === 0) return !this.nested && item(this.plan.entries, ctx.id).constructorBody ? join3("return ", this.receiver, ";") : "return;";
            return join3("return ", this.returned(ctx, parts.at(0)), ";");
        }
        if (role === "Yield") return join3("yield ", this.expression(ctx, parts.at(0), ctx.result, false), ";");
        if (role === "Throw") return join3("throw ", this.expression(ctx, parts.at(0), null, false), ";");
        if (role === "Break") return "break;";
        if (role === "Continue") return this.continueLabel === null ? "continue;" : join3("break ", this.continueLabel, ";");
        if (role === "Branch" && syntax === "If") {
            const first = rowCount(this.pending);
            let test = this.expression(ctx, parts.at(0), null, false);
            const scoped = rowCount(this.pending) !== first;
            const pad = scoped ? concat(indent, "    ") : indent;
            let start = "";
            if (scoped) {
                const saved = this.temp();
                start = join5("{\n", pad, this.protect(first, join4(saved, " = ", test, ";")), "\n", pad);
                test = saved;
            }
            const then = this.statement(ctx, parts.at(1), pad);
            const other = parts.count() === 3 ? concat(" else ", this.statement(ctx, parts.at(2), pad)) : "";
            return concat(join3(start, "if (", test), join4(") ", then, other, (scoped ? join3("\n", indent, "}") : "")));
        }
        if (role === "Branch" && (syntax === "While" || syntax === "For")) return this.loop(ctx, use, indent);
        if (role === "Try") return this.protectedStatement(ctx, site, indent);
        if (role === "Discard" || role === "DeclareLocal" || role === "BindLocal") {
            const initial = this.initializer(ctx, site);
            return concat(initial.text, (initial.inline ? ";" : ""));
        }
        return this.fail(ctx, site, concat("Unsupported statement ", role));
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
        let body = this.statement(ctx, entry.body(), "");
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
