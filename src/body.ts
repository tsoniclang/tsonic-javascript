import { prepare, symbol } from "./release.js";
import { Temporaries } from "./unions.js";
import { item } from "./platform/rows.js";
import type { CheckedConstant, CheckedUse, NodeRef, TypeRef } from "@tsonic/host";
import { deferred, taskSource } from "./deferred.js";
import { Construction } from "./construction.js";
import { parameter, resultHome, taggedPayload } from "./locations.js";
import { arrayClass, literal, numeric } from "./numbers.js";
import { input, ungroup, type Plan, type Procedure } from "./plan.js";
import { bindingName, decimal, indent, quote } from "./text.js";

// A compile-time description only. No runtime accessor object or delayed writeback.
class Place {
    readonly base: string;
    readonly key: string | null;
    readonly setup: string;

    constructor(base: string, key: string | null, setup: string) {
        this.base = base;
        this.key = key;
        this.setup = setup;
    }

    read(): string { return this.key === null ? this.base : this.base + "[" + this.key + "]"; }

    withSetup(text: string): string { return this.setup === "" ? text : "(" + this.setup + text + ")"; }
}

class Alias {
    readonly binding: NodeRef;
    readonly place: Place;

    constructor(binding: NodeRef, place: Place) {
        this.binding = binding;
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
    value: string | null = null;
    release: string | null = null;
}

export class Body {
    private readonly plan: Plan;
    private readonly proc: Procedure;
    private readonly receiver: string;
    private scratch: Temporaries;
    private readonly pending: string[] = [];
    private readonly aliases: Alias[] = [];
    private depth = 0;
    private keyBuffer = false;
    private captures: number | null = null;
    private nested = false;
    private continueLabel: string | null = null;
    private construction: Construction | null = null;
    private returnType: TypeRef;
    private returnHome: number;
    private ownedResult: boolean;
    private region: PendingResult | null = null;

    constructor(plan: Plan, proc: Procedure) {
        this.plan = plan;
        this.proc = proc;
        this.scratch = new Temporaries(plan.prefix);
        this.receiver = plan.prefix + "self";
        this.returnType = proc.entry.value().resultType();
        this.returnHome = proc.result;
        this.ownedResult = proc.signature.value().resultAccess() === "Value";
    }

    private use(site: NodeRef): CheckedUse { return this.plan.use(this.proc, site).value(); }

    private fail(site: NodeRef, reason: string): string {
        this.plan.refuse("JS_OPERATION", reason, this.proc, site);
        return "";
    }

    private temp(): string {
        return this.scratch.next();
    }

    private local(site: NodeRef): string {
        const node = this.proc.node(site).value();
        const name = this.proc.node(node.children().at(0)).value().name();
        if (this.plan.output(this.proc).shadows(name)) return this.plan.prefix + "local" + decimal(node.span().start());
        return bindingName(name, this.plan.prefix + "local", node.span().start());
    }

    private selector(position: number): string {
        const home = this.plan.homes.at(item(this.proc.homes, position));
        return home.dynamic || home.selector === null ? this.plan.prefix + "key" + decimal(position) : home.selector;
    }

    private variable(use: CheckedUse): Place {
        const role = use.kind();
        if (role === "Receiver" || role === "ReceiverCopy") {
            const home = this.plan.homes.at(this.proc.receiverHome);
            const selector = home.dynamic || home.selector === null ? this.plan.prefix + "receiverKey" : home.selector;
            return new Place(this.receiver, home.indirect ? selector : null, "");
        }
        if (role === "ParameterRead" || role === "ParameterPlace" || role === "ParameterCopy") {
            const position = parameter(use);
            const name = input(this.plan, this.proc, position);
            if (this.plan.homes.at(item(this.proc.homes, position)).indirect) return new Place(name, this.selector(position), "");
            return new Place(name, this.proc.boxedParameter(position) ? "0" : null, "");
        }
        const binding = use.local();
        for (const alias of this.aliases) if (alias.binding.same(binding)) return alias.place;
        return new Place(this.local(binding), this.proc.isBoxed(binding) ? "0" : null, "");
    }

    private address(site: NodeRef, repeat: boolean, payload = false): Place {
        const use = ungroup(this.plan, this.proc, site).value();
        if (payload && taggedPayload(this.plan, use)) {
            const container = this.address(site, false);
            if (!repeat) return new Place(container.read(), quote("value"), container.setup);
            const temp = this.temp();
            return new Place(temp, quote("value"), container.setup + temp + " = " + container.read() + ", ");
        }
        const captured = this.proc.captured(this.plan.program, this.captures, site);
        if (captured !== null) return new Place(captured.name, captured.boxed ? "0" : null, "");
        const role = use.kind();
        const children = this.proc.node(use.node()).value().children();
        if (role === "SourceCall" || role === "MethodCall" || role === "ValueCall" || role === "ExternalCall") {
            const result = resultHome(this.plan, use);
            const home = result === null ? null : this.plan.homes.at(result);
            if (home === null || !home.indirect) return new Place(this.invocation(use), null, "");
            if (!home.dynamic && home.selector !== null) return new Place(this.invocation(use), home.selector, "");
            this.keyBuffer = true;
            const buffer = this.plan.prefix + "keys";
            const base = this.temp();
            const key = this.temp();
            return new Place(base, key, base + " = " + this.invocation(use, buffer) + ", " + key + " = " + buffer + "[0], ");
        }
        if (role === "Conditional") {
            const condition = this.expression(children.at(0));
            const first = this.address(children.at(1), false, payload);
            const second = this.address(children.at(2), false, payload);
            if (first.key === second.key) {
                const base = "(" + condition + " ? " + first.withSetup(first.base) + " : " + second.withSetup(second.base) + ")";
                return new Place(base, first.key, "");
            }
            if (first.key === null || second.key === null) return new Place(this.fail(site, "Incompatible conditional places"), null, "");
            const base = this.temp();
            const key = this.temp();
            const choose = condition + " ? (" + first.setup + base + " = " + first.base + ", " + key + " = " + first.key + ")"
                + " : (" + second.setup + base + " = " + second.base + ", " + key + " = " + second.key + ")";
            return new Place(base, key, "(" + choose + "), ");
        }
        if (role === "FieldRead" || role === "FieldPlace" || role === "FieldCopy") {
            const base = this.expression(children.at(0), null, true);
            const field = this.plan.declaration(use.declaration()).value().name();
            const key = quote(field);
            if (use.fieldAccess() === "Mut" && (role !== "FieldPlace" || use.fieldInstallation() === "Value")) {
                const grant = this.plan.homes.at(this.plan.grant(use.declaration()));
                if (grant.indirect) {
                    const dynamic = grant.dynamic || grant.selector === null;
                    const holder = repeat || dynamic ? this.temp() : base;
                    const selector = dynamic ? holder + "[" + quote(this.plan.prefix + field) + "]" : grant.selector;
                    return new Place(holder + "[" + key + "]", selector, holder === base ? "" : holder + " = " + base + ", ");
                }
            }
            if (!repeat) return new Place(base, key, "");
            const temp = this.temp();
            return new Place(temp, key, temp + " = " + base + ", ");
        }
        if (role === "PayloadRead" || role === "PayloadCopy" || role === "PayloadPlace") {
            const base = this.expression(children.at(0), null, true);
            if (!repeat) return new Place(base, quote("value"), "");
            const temp = this.temp();
            return new Place(temp, quote("value"), temp + " = " + base + ", ");
        }
        if (role === "IndexRead" || role === "IndexPlace" || role === "IndexCopy") {
            const base = this.expression(children.at(0), null, true);
            const index = this.expression(children.at(1));
            const dynamic = use.indexMode() === "Dynamic";
            if (!repeat && !dynamic) return new Place(base, index, "");
            const holder = this.temp();
            const offset = this.temp();
            let checked = index;
            if (dynamic) {
                const verify = this.plan.output(this.proc).helpers.define("index", "array, index",
                    "    if (!(index >= 0 && index < array.length)) throw new RangeError(\"Bounds\");\n    return index;");
                checked = verify + "(" + holder + ", " + index + ")";
            }
            return new Place(holder, offset, holder + " = " + base + ", " + offset + " = " + checked + ", ");
        }
        if (role === "ParameterRead" || role === "ParameterPlace" || role === "ParameterCopy"
            || role === "LocalRead" || role === "LocalCopy" || role === "LocalPlace" || role === "Receiver") {
            return this.variable(use);
        }
        return new Place(this.fail(site, "Cannot address " + role), null, "");
    }

    private constant(site: NodeRef, value: CheckedConstant, storage: TypeRef): string {
        const expression = this.materialize(site, value);
        return this.plan.unions.adapt(this.plan.program, value.type(), storage, expression, this.scratch);
    }

    private materialize(site: NodeRef, value: CheckedConstant): string {
        const kind = value.kind();
        if (kind === "Boolean") return value.boolean() ? "true" : "false";
        if (kind === "String") return quote(value.text());
        if (kind === "Absence") return "null";
        if (kind === "Fin") return decimal(value.index());
        if (kind === "FixedArray") {
            const values: string[] = [];
            const element = this.plan.type(value.type()).value().typeArgument(0);
            for (let i = 0; i < value.count(); i += 1) values.push(this.constant(site, value.at(i), element));
            return this.array(site, value.type(), values);
        }
        if (kind === "Nominal") {
            const layout = this.plan.type(value.type()).value();
            if (layout.fieldCount() !== value.count()) return this.fail(site, "Inconsistent constant layout");
            const fields: string[] = [];
            for (let i = 0; i < layout.fieldCount(); i += 1) {
                const key = quote(this.plan.declaration(layout.fieldAt(i)).value().name());
                const field = layout.fieldType(i);
                if (field === null) return this.fail(site, "Unresolved constant field");
                fields.push("[" + key + "]: " + this.constant(site, value.at(i), field));
            }
            return "({ " + fields.join(", ") + " })";
        }
        return literal(kind, value.high(), value.low());
    }

    private array(site: NodeRef, ref: TypeRef, values: string[] | null): string {
        const type = this.plan.type(ref).value();
        const element = this.plan.type(type.typeArgument(0)).value().kind();
        const count = this.plan.type(type.typeArgument(1)).value().staticLow();
        const domain = numeric(element);
        const length = decimal(count);
        if (domain !== null) return "new " + arrayClass(domain) + "(" + (values === null ? length : "[" + values.join(", ") + "]") + ")";
        if (values !== null) return "[" + values.join(", ") + "]";
        if (element === "Boolean") return "new Array(" + length + ").fill(false)";
        if (element === "Absence" || element === "Union") {
            const storage = this.plan.type(type.typeArgument(0)).value();
            if (element === "Absence") return "new Array(" + length + ").fill(null)";
            for (let i = 0; i < storage.alternativeCount(); i += 1) {
                if (this.plan.type(storage.alternative(i)).value().kind() === "Absence") return "new Array(" + length + ").fill(null)";
            }
        }
        if (count === 0) return "[]";
        return this.fail(site, "No zero storage for " + element);
    }

    private take(origin: Place): string {
        const saved = this.temp();
        return "(" + origin.setup + saved + " = " + origin.read() + ", " + origin.read() + " = void 0, " + saved + ")";
    }

    private acquire(value: string, release: string, transfers: string[] | null): string {
        const slot = this.temp();
        this.pending.push("if (" + slot + " !== void 0) { " + release + "(" + slot + "); " + slot + " = void 0; }");
        if (transfers !== null) transfers.push(slot + " = void 0");
        return "(" + slot + " = " + value + ")";
    }

    private argument(site: NodeRef, type: TypeRef, owned: boolean, later: boolean, transfers: string[]): string {
        const value = this.expression(site, type, !owned);
        if (!owned || !later) return value;
        const drop = symbol(this.plan.program, this.plan, this.proc, site, type);
        return drop === null ? value : this.acquire(value, drop, transfers);
    }

    private handoff(values: string[], transfers: string[]): void {
        if (transfers.length === 0) return;
        // No owner leaves the preparation scope until the final operand succeeds.
        const last = values.length - 1;
        const saved = this.temp();
        values[last] = "(" + saved + " = " + item(values, last) + ", " + transfers.join(", ") + ", " + saved + ")";
    }

    private invocation(use: CheckedUse, output: string | null = null): string {
        const role = use.kind();
        const site = use.node();
        const args: string[] = [];
        const transfers: string[] = [];
        let target: string;
        let setup = "";
        let callee: Procedure | null = null;
        if (role === "ExternalCall") {
            const name = this.plan.provider(this.proc, use);
            if (name === null) return "";
            target = name;
        } else if (role === "ValueCall") {
            target = "(" + this.argument(use.callee(), use.callableType(), false, true, transfers) + ")";
        } else if (role === "MethodCall" && use.endpoint() === "InterfaceEndpoint") {
            const receiver = use.receiver();
            if (receiver === null) return this.fail(site, "Missing interface receiver");
            const holder = this.temp();
            setup = holder + " = " + this.argument(receiver, this.use(receiver).type(), use.receiverAccess() === "Owned",
                use.argumentCount() > 0, transfers) + ", ";
            target = holder + "." + this.plan.slot(use.declaration());
            args.push(holder + ".value");
        } else {
            if (role === "Construct" && use.initializer() === null) return "({})";
            callee = item(this.plan.entries, this.plan.require(use.entry()));
            target = this.plan.call(this.proc, callee.ref);
            if (role === "MethodCall") {
                const receiver = use.receiver();
                if (receiver !== null && this.plan.homes.at(callee.receiverHome).indirect) {
                    const place = this.address(receiver, false, use.receiverPlace() === "Payload");
                    if (place.key === null) return this.fail(receiver, "Receiver requires a caller location");
                    args.push(place.withSetup(place.base));
                    if (this.plan.homes.at(callee.receiverHome).dynamic || this.plan.homes.at(callee.receiverHome).selector === null) args.push(place.key);
                } else if (receiver !== null) args.push(this.argument(receiver, this.use(receiver).type(),
                    use.receiverAccess() === "Owned", use.argumentCount() !== 0, transfers));
            }
        }
        for (let index = 0; index < use.argumentCount(); index += 1) {
            const actual = use.argumentAt(index);
            if (use.argumentAccess(index) !== "MutArgument") {
                const signature = callee === null ? this.plan.type(use.callableType()).value() : callee.signature.value();
                args.push(this.argument(actual, signature.parameterType(index), use.argumentAccess(index) === "OwnedArgument",
                    index + 1 !== use.argumentCount(), transfers));
                continue;
            }
            const home = callee === null ? null : this.plan.homes.at(item(callee.homes, index));
            if (home !== null && !home.indirect) {
                args.push(this.expression(actual));
                continue;
            }
            const address = this.address(actual, false, use.argumentPlace(index) === "Payload");
            if (address.key === null) return this.fail(actual, "Mutable input has no caller-owned storage");
            args.push(address.withSetup(address.base));
            if (home === null || home.dynamic || home.selector === null) args.push(address.key);
            else if (home.selector !== address.key) return this.fail(actual, "Inconsistent field location");
        }
        if (output !== null) args.push(output);
        this.handoff(args, transfers);
        const call = target + "(" + args.join(", ") + ")";
        return setup === "" ? call : "(" + setup + call + ")";
    }

    private arrow(use: CheckedUse): string {
        const nested = new Body(this.plan, this.proc);
        nested.depth = this.depth;
        nested.nested = true;
        nested.aliases.push(...this.aliases);
        nested.captures = this.proc.environment(use.node());
        const inputs: string[] = [];
        const values: string[] = [];
        const releases: string[] = [];
        if (use.captureCount() !== 0 && use.captureGrant(0) === "Owned") {
            const captured = nested.captures;
            if (captured === null) return this.fail(use.node(), "Missing closure environment");
            for (let i = 0; i < use.captureCount(); i += 1) {
                const release = symbol(this.plan.program, this.plan, this.proc, use.node(), use.captureStorage(i));
                const place = this.address(use.captureSite(i), release !== null);
                const slot = this.proc.environments.slot(captured, i);
                const value = release === null ? place.withSetup(place.read()) : this.take(place);
                inputs.push(slot.name);
                values.push(slot.boxed ? "[" + value + "]" : value);
                if (release !== null) releases.push("if (" + slot.read() + " !== void 0) " + release + "(" + slot.read() + ");");
            }
        }
        const signature = this.plan.type(use.type()).value();
        nested.returnType = signature.resultType();
        nested.returnHome = this.proc.loan(this.plan.homes, use.node());
        nested.ownedResult = signature.resultAccess() === "Value";
        const children = this.proc.node(use.node()).value().children();
        const args: string[] = [];
        const setup: string[] = [];
        const parameters: string[] = [];
        for (let i = 0; i < signature.parameterCount(); i += 1) {
            const binding = children.at(i);
            const name = this.local(binding);
            args.push(name);
            if (signature.parameterAccess(i) === "MutArgument") {
                const key = this.plan.prefix + "argKey" + decimal(this.proc.node(binding).value().span().start());
                args.push(key);
                nested.aliases.push(new Alias(binding, new Place(name, key, "")));
            } else {
                const boxed = this.proc.isBoxed(binding);
                if (boxed) setup.push(name + " = [" + name + "];");
                if (signature.parameterAccess(i) === "OwnedArgument") {
                    const cleanup = nested.bindingCleanup(binding, boxed ? name + "[0]" : name);
                    if (cleanup !== null) parameters.push(cleanup);
                }
            }
        }
        if (this.plan.homes.at(nested.returnHome).indirect) args.push(this.plan.prefix + "out");
        const body = children.at(children.count() - 1);
        const block = this.proc.node(body).value().kind() === "Block";
        const code = block ? nested.statement(body, "") : nested.returned(body);
        const lead = nested.preamble(setup);
        let result = code;
        if (parameters.length !== 0) {
            const content = block ? code.slice(1, -1).trimEnd() : "\n    " + nested.protect(0, "return " + code + ";");
            result = "{" + lead + "\n    try {" + indent(content) + "\n    } finally {\n        "
                + parameters.reverse().join("\n        ") + "\n    }\n}";
        } else if (block) result = "{" + lead + code.slice(1);
        else if (lead !== "") result = "{" + lead + "\n    " + nested.protect(0, "return " + code + ";") + "\n}";
        const arrow = "((" + args.join(", ") + ") => " + indent(result) + ")";
        if (inputs.length === 0) return arrow;
        const fn = this.plan.prefix + "closure";
        const closure = releases.length === 0 ? arrow
            : "{ const " + fn + " = " + arrow + "; " + fn + ".release = () => { "
                + releases.reverse().join(" ") + " }; return " + fn + "; }";
        return "((" + inputs.join(", ") + ") => " + closure + ")(" + values.join(", ") + ")";
    }

    private expression(site: NodeRef, expected: TypeRef | null = null, observed = false): string {
        if (this.plan.diagnostic !== null) return "";
        if (this.depth >= 384) {
            this.plan.refuse("JS_LIMIT", "Expression nesting exceeds the Node emission limit", this.proc, site);
            return "";
        }
        this.depth += 1;
        const use = this.use(site);
        const role = use.kind();
        if (role === "OperatorUpdate") {
            const update = this.operatorUpdate(use);
            this.depth -= 1;
            return update;
        }
        const copy = role === "LocalCopy" || role === "ParameterCopy" || role === "ReceiverCopy" || role === "IndexCopy"
            || role === "PayloadCopy" || role === "FieldCopy" || role === "ExplicitCopy" || ((role === "MethodCall" || role === "SourceCall"
                || role === "ValueCall" || role === "ExternalCall" || role === "OperatorCall") && use.copiesResult());
        let raw = this.proc.captured(this.plan.program, this.captures, site)?.read() ?? this.lower(use, observed);
        if (role === "LocalRead" || role === "LocalCopy" || role === "ParameterRead" || role === "ParameterCopy"
            || role === "FieldRead" || role === "FieldCopy" || role === "IndexRead" || role === "IndexCopy"
            || role === "PayloadRead" || role === "PayloadCopy") {
            raw = this.plan.unions.adapt(this.plan.program, use.storageType(), use.type(), raw, this.scratch);
        }
        const result = this.deliver(use, use.type(), raw, copy, observed, expected);
        this.depth -= 1;
        return result;
    }

    private deliver(use: CheckedUse, type: TypeRef, raw: string, copy: boolean, observed: boolean, expected: TypeRef | null): string {
        const site = use.node();
        let value = raw;
        if (copy && this.plan.diagnostic === null) {
            value = this.plan.output(this.proc).copies.emit(this.plan.program, this.plan.unions, this.plan.output(this.proc).helpers, type, raw);
            const error = this.plan.output(this.proc).copies.error;
            if (error !== null) return this.fail(site, error);
        }
        const supply = use.interfaceDelivery();
        if (supply !== null && this.plan.diagnostic === null) {
            const fields = ["value: " + value];
            for (let i = 0; i < supply.slotCount(); i += 1) {
                const key = this.plan.slot(supply.requirementAt(i));
                fields.push(key + ": " + this.plan.call(this.proc, supply.implementationAt(i)));
            }
            const drop = symbol(this.plan.program, this.plan, this.proc, site, supply.sourceType());
            fields.push("drop: " + (drop ?? "null"));
            value = "({ " + fields.join(", ") + " })";
        }
        if (observed && use.releaseKind() !== null && use.releaseRole() === "Temporary" && this.plan.diagnostic === null) {
            const direct = use.kind() === "Closure" && (use.captureCount() === 0 || use.captureGrant(0) !== "Owned"
                || !this.proc.environments.needsRelease(site));
            if (!direct) {
                const drop = symbol(this.plan.program, this.plan, this.proc, site, supply?.interfaceType() ?? use.releaseStorage());
                if (drop !== null) value = this.acquire(value, drop, null);
            }
        }
        if (expected !== null && this.plan.type(expected).value().kind() === "Union" && this.plan.diagnostic === null) {
            value = this.plan.unions.adapt(this.plan.program, supply?.interfaceType() ?? type, expected, value, this.scratch);
        }
        return value;
    }

    private operatorUpdate(use: CheckedUse): string {
        const callee = item(this.plan.entries, this.plan.require(use.entry()));
        const signature = callee.signature.value();
        const operand = this.use(use.argumentAt(0));
        const address = this.address(operand.node(), true, use.updatePlace() === "Payload");
        const target = address.read();
        const drop = use.releaseKind() !== null && use.releaseRole() === "Overwrite"
            ? symbol(this.plan.program, this.plan, this.proc, use.node(), use.releaseStorage()) : null;
        const prior = drop === null ? null : this.temp();
        const left = this.deliver(operand, operand.type(), prior ?? target, false, true, signature.parameterType(0));
        const right = this.expression(use.argumentAt(1), signature.parameterType(1), true);
        const call = this.plan.call(this.proc, callee.ref) + "(" + left + ", " + right + ")";
        const value = this.deliver(use, signature.resultType(), call, use.copiesResult(), false, operand.type());
        if (prior === null) return address.withSetup(target + " = " + value);

        // A failing operand or operator leaves the installed owner intact.
        const next = this.temp();
        return "(" + address.setup + prior + " = " + target + ", " + next + " = " + value + ", "
            + drop + "(" + prior + "), " + target + " = " + next + ")";
    }

    private lower(use: CheckedUse, observed: boolean): string {
        const role = use.kind();
        const site = use.node();
        const node = this.proc.node(site).value();
        const children = node.children();
        const helpers = this.plan.output(this.proc).helpers;
        if (role === "True") return "true";
        if (role === "False") return "false";
        if (role === "Absence") return "null";
        if (role === "String") return quote(node.stringValue());
        if (role === "Numeric") {
            const kind = numeric(this.plan.type(use.type()).value().kind());
            if (kind === null) throw new Error("Missing numeric domain");
            return literal(kind, use.literalHigh(), use.literalLow());
        }
        if (role === "StaticRead" || role === "Comptime" || role === "ConstantRead") return this.constant(site, use.constant(), use.type());
        if (role === "LocalRead" || role === "LocalCopy" || role === "LocalPlace" || role === "ParameterRead"
            || role === "ParameterPlace" || role === "ParameterCopy" || role === "Receiver" || role === "ReceiverCopy") {
            return this.variable(use).read();
        }
        if (role === "FieldRead" || role === "FieldPlace" || role === "FieldCopy" || role === "IndexRead"
            || role === "IndexPlace" || role === "IndexCopy" || role === "PayloadCopy" || role === "PayloadRead" || role === "PayloadPlace") {
            const place = this.address(site, false);
            return place.withSetup(place.read());
        }
        if (role === "Discard") {
            const source = children.at(0);
            const origin = ungroup(this.plan, this.proc, source).value();
            if (origin.releaseKind() === null || origin.releaseRole() !== "Temporary") return this.expression(source, null, true);
            const value = this.expression(source);
            const drop = symbol(this.plan.program, this.plan, this.proc, source, origin.releaseStorage());
            return drop === null ? value : drop + "(" + value + ")";
        }
        if (role === "Group" || role === "LiteralSign") return this.expression(children.at(0), null, observed);
        if (role === "CheckOverflow") return this.expression(children.at(1), null, observed);
        if (role === "Unsafe") {
            const arrow = this.proc.node(ungroup(this.plan, this.proc, children.at(1)).value().node()).value().children();
            return this.expression(arrow.at(arrow.count() - 1), null, observed);
        }
        if (role === "Await") return "(yield " + this.expression(children.at(0)) + ")";
        if (role === "Closure") return this.arrow(use);
        if (role === "ExplicitMove") {
            const source = use.argumentAt(0);
            if (!prepare(this.plan.program, this.plan, this.proc, site, use.type())) return this.expression(source);
            return this.take(this.address(source, true));
        }
        if (role === "MoveClosure" || role === "ExplicitCopy") return this.expression(use.argumentAt(0));
        if (role === "Not") return "(!" + this.expression(children.at(0)) + ")";
        if (role === "TypeTest") {
            const arg = use.argumentAt(0);
            return this.plan.unions.partition(this.plan.program, this.use(arg).type(), use.matchedType(), use.remainingType(),
                this.expression(arg, null, true), this.temp());
        }
        if (role === "Conditional") return "(" + this.expression(children.at(0)) + " ? " + this.expression(children.at(1), use.type(), observed)
            + " : " + this.expression(children.at(2), use.type(), observed) + ")";
        if (role === "Coalesce") {
            const first = children.at(0);
            const left = this.expression(first, null, observed);
            const right = this.expression(children.at(1), use.type(), observed);
            const from = this.use(first).type();
            if (this.plan.unions.tagged(this.plan.program, from) === this.plan.unions.tagged(this.plan.program, use.type())) {
                return "(" + left + " ?? " + right + ")";
            }
            const temp = this.temp();
            const present = this.plan.unions.adapt(this.plan.program, use.presentType(), use.type(), temp, this.scratch);
            return "(" + temp + " = " + left + ", " + temp + " === null ? " + right + " : " + present + ")";
        }
        if (role === "AndThen" || role === "OrElse" || role === "Equal" || role === "NotEqual") {
            const op = role === "AndThen" ? "&&" : role === "OrElse" ? "||" : role === "Equal" ? "===" : "!==";
            return "(" + this.expression(children.at(0), null, true) + " " + op + " " + this.expression(children.at(1), null, true) + ")";
        }
        if (role === "Arithmetic") {
            const left = this.expression(children.at(0));
            const right = children.count() === 2 ? this.expression(children.at(1)) : null;
            return helpers.arithmetic(use.operandDomain(), use.operator(), use.arithmeticPolicy(), left, right);
        }
        if (role === "Compound") {
            const address = this.address(children.at(0), true, use.updatePlace() === "Payload");
            const left = address.read();
            const right = this.expression(children.at(1));
            const result = helpers.arithmetic(use.operandDomain(), use.operator(), use.arithmeticPolicy(), left, right);
            return address.withSetup(left + " = " + result);
        }
        if (role === "InitializeField" || role === "ReplaceField" || role === "ConditionalFieldWrite"
            || role === "InitializeLocal" || role === "ReplaceLocal" || role === "ConditionalLocalWrite"
            || role === "ReplacePayload" || role === "InitializeParameter" || role === "ReplaceParameter" || role === "ConditionalParameterWrite" || role === "ReplaceIndex") {
            const destination = ungroup(this.plan, this.proc, children.at(0)).value();
            const storage = destination.storageType();
            if (destination.kind() === "FieldPlace" && destination.fieldInstallation() === "Mut") {
                const grant = this.plan.homes.at(this.plan.grant(destination.declaration()));
                if (grant.indirect) {
                    const dynamic = grant.dynamic || grant.selector === null;
                    const target = this.address(children.at(0), dynamic);
                    const origin = this.address(children.at(1), false, true);
                    if (origin.key === null) return this.fail(site, "Missing address for mutable view field");
                    const field = this.plan.declaration(destination.declaration()).value().name();
                    const select = dynamic ? ", " + target.base + "[" + quote(this.plan.prefix + field) + "] = " + origin.key : "";
                    return "(" + target.setup + origin.setup + target.read() + " = " + origin.base + select + ")";
                }
            }
            const duty = use.releaseKind() === null ? null : use.releaseRole();
            const release = duty === "Overwrite" || role === "ConditionalFieldWrite"
                ? symbol(this.plan.program, this.plan, this.proc, site, storage) : null;
            const address = this.address(children.at(0), release !== null);
            const value = this.expression(children.at(1), storage);
            let installed = "";
            if (duty === "Installation" && this.construction !== null) {
                const owner = this.proc.entry.value().containingType();
                if (owner === null) return this.fail(site, "Missing installation owner");
                installed = this.construction.record(this.plan.type(owner).value(), destination);
            }
            const target = address.read();
            if (release !== null) {
                const next = this.temp();
                const start = "(" + address.setup + next + " = " + value + ", ";
                const replace = release + "(" + target + "), " + target + " = " + next;
                if (duty === "Installation" && role === "ConditionalFieldWrite") {
                    const key = quote(this.plan.declaration(destination.declaration()).value().name());
                    const present = "Object.hasOwn(" + address.base + ", " + key + ") && " + target + " !== void 0";
                    return start + present + " ? (" + replace + ") : (" + target + " = " + next + installed + "))";
                }
                return start + target + " !== void 0 && " + replace + ")";
            }
            const assignment = address.withSetup(target + " = " + value);
            return installed === "" ? assignment : "(" + assignment + installed + ")";
        }
        if (role === "Convert") {
            const arg = use.argumentAt(0);
            const from = numeric(this.plan.type(this.use(arg).type()).value().kind());
            const to = numeric(this.plan.type(use.type()).value().kind());
            if (from === null || to === null) return this.fail(site, "Missing numeric conversion domain");
            return helpers.convert(from, to, use.conversionRule(), use.arithmeticPolicy(), this.expression(arg));
        }
        if (role === "SourceCall" || role === "MethodCall" || role === "ValueCall" || role === "ExternalCall") {
            const result = this.address(site, false);
            return result.withSetup(result.read());
        }
        if (role === "Construct" || role === "OperatorCall") return this.invocation(use);
        if (role === "FunctionValue") return this.plan.call(this.proc, use.entry());
        if (role === "ExternalValue") return this.plan.provider(this.proc, use) ?? "";
        if (role === "FinFrom") {
            const type = this.plan.type(use.type()).value();
            for (let i = 0; i < type.alternativeCount(); i += 1) {
                const bound = this.plan.type(type.alternative(i)).value();
                if (bound.kind() !== "Fin") continue;
                const extent = this.plan.type(bound.typeArgument(0)).value().staticLow();
                const index = this.temp();
                return "(" + index + " = " + this.expression(use.argumentAt(0)) + ", " + index + " < "
                    + decimal(extent) + " ? " + index + " : null)";
            }
            return this.fail(site, "Missing finite index extent");
        }
        if (role === "FixedArrayZero") return this.array(site, use.type(), null);
        if (role === "FixedArrayElements") {
            const elements: string[] = [];
            const element = this.plan.type(use.type()).value().typeArgument(0);
            const transfers: string[] = [];
            for (let i = 0; i < use.argumentCount(); i += 1) {
                elements.push(this.argument(use.argumentAt(i), element, true, i + 1 < use.argumentCount(), transfers));
            }
            this.handoff(elements, transfers);
            return this.array(site, use.type(), elements);
        }
        if (role === "ResourceBuild") {
            const type = this.plan.type(use.type()).value();
            if (type.kind() === "Error") return "new Error(" + this.expression(use.argumentAt(0)) + ")";
            const storage = type.typeArgument(0);
            const value = this.expression(use.argumentAt(0), storage);
            if (type.kind() === "Mutex") {
                return this.plan.mutex(this.proc, site, storage, "create", value);
            }
            if (type.kind() === "Shared") return "({ value: " + value + ", owners: 1n })";
            if (type.kind() === "Atomic") {
                const domain = this.plan.type(storage).value().kind();
                const scalar = numeric(domain);
                if (scalar === null && domain !== "Boolean") return this.fail(site, "Invalid atomic domain");
                const name = scalar === null ? "Uint8Array" : arrayClass(scalar);
                const create = helpers.define("atomic" + domain, "initial",
                    "    const cell = new " + name + "(new SharedArrayBuffer(" + name + ".BYTES_PER_ELEMENT));\n"
                    + "    Atomics.store(cell, 0, initial);\n    return cell;");
                return create + "(" + value + ")";
            }
            return this.fail(site, "Missing construction provider for " + type.kind());
        }
        if (role === "ResourceCall") {
            const base = this.proc.node(use.callee()).value().children().at(0);
            const handle = this.expression(base, null, true);
            const operation = use.resourceOperation();
            if (operation === "Weaken") return handle;
            if (operation === "Upgrade") {
                const upgrade = helpers.define("upgrade", "handle",
                    "    if (handle.owners === 0n) return null;\n    handle.owners += 1n;\n    return handle;");
                return upgrade + "(" + handle + ")";
            }
            if (operation === "Load") {
                const read = "Atomics.load(" + handle + ", 0)";
                return this.plan.type(use.type()).value().kind() === "Boolean" ? "(" + read + " !== 0)" : read;
            }
            if (operation === "Store") return "(void Atomics.store(" + handle + ", 0, " + this.expression(use.argumentAt(0)) + "))";
            return this.plan.mutex(this.proc, site,
                this.plan.type(use.type()).value().typeArgument(0), "acquire", handle);
        }
        return this.fail(site, "Unsupported expression " + role);
    }

    private initializer(site: NodeRef): Initializer {
        const use = this.use(site);
        const first = this.pending.length;
        if (use.kind() !== "DeclareLocal" && use.kind() !== "BindLocal") {
            const expression = this.expression(site);
            if (this.pending.length === first) return new Initializer(expression, true);
            return new Initializer(this.protect(first, expression + ";"), false);
        }
        const node = this.proc.node(site).value();
        const children = node.children();
        const name = this.local(site);
        const boxed = this.proc.isBoxed(site);
        if (use.kind() === "DeclareLocal") return new Initializer("let " + name + (boxed ? " = []" : ""), true);
        const source = children.at(children.count() - 1);
        let bindings = name;
        let assignment: string;
        let immutable = node.kind() === "Const" && use.releaseKind() === null;
        if (use.localAccess() === "Mut" && this.plan.homes.at(this.proc.loan(this.plan.homes, site)).indirect) {
            const location = this.address(source, false, true);
            if (location.key === null) return new Initializer(this.fail(source, "Borrowed initializer requires addressable storage"), false);
            const home = this.plan.homes.at(this.proc.loan(this.plan.homes, site));
            const fixed = !home.dynamic && home.selector !== null;
            const key = fixed ? location.key : this.plan.prefix + "slot" + decimal(node.span().start());
            this.aliases.push(new Alias(site, new Place(name, key, "")));
            if (!fixed) bindings += ", " + key;
            assignment = name + " = " + location.withSetup(location.base) + (fixed ? "" : ", " + key + " = " + location.key);
            immutable = true;
        } else {
            const value = this.expression(source, use.type());
            assignment = name + " = " + (boxed ? "[" + value + "]" : value);
        }
        if (this.pending.length > first) {
            return new Initializer("let " + bindings + "; " + this.protect(first, assignment + ";"), false);
        }
        return new Initializer((immutable ? "const " : "let ") + assignment, true);
    }

    private bindingCleanup(site: NodeRef, value: string): string | null {
        const use = this.use(site);
        if (use.releaseKind() === null || use.releaseRole() !== "Binding") return null;
        const drop = symbol(this.plan.program, this.plan, this.proc, site, use.releaseStorage());
        return drop === null ? null : "if (" + value + " !== void 0) " + drop + "(" + value + ");";
    }

    private localCleanup(site: NodeRef): string | null {
        const use = this.use(site);
        if (use.kind() !== "BindLocal" && use.kind() !== "DeclareLocal") return null;
        return this.bindingCleanup(site, this.local(site) + (this.proc.isBoxed(site) ? "[0]" : ""));
    }

    private block(site: NodeRef, indent: string): string {
        const nodes = this.proc.node(site).value().children();
        const lines: string[] = ["{"];
        const releases: string[] = [];
        let pad = indent + "    ";
        if (!this.nested && site.same(this.proc.entry.value().body())) {
            const inputs = [this.proc.entry.value().functionNode(), ...this.proc.parameterSites];
            for (let i = 0; i < inputs.length; i += 1) {
                const source = item(inputs, i);
                const value = i === 0 ? this.receiver : input(this.plan, this.proc, i - 1) + (this.proc.boxedParameter(i - 1) ? "[0]" : "");
                const cleanup = this.bindingCleanup(source, value);
                if (cleanup === null) continue;
                releases.push(cleanup);
                lines.push(pad + "try {");
                pad += "    ";
            }
            if (this.proc.declaration.value().functionKind() === "Generator") lines.push(pad + "yield;");
        }
        for (let i = 0; i < nodes.count() && this.plan.diagnostic === null; i += 1) {
            const child = nodes.at(i);
            lines.push(pad + this.statement(child, pad));
            const cleanup = this.localCleanup(child);
            if (cleanup === null) continue;
            releases.push(cleanup);
            lines.push(pad + "try {");
            pad += "    ";
        }
        for (let i = releases.length; i > 0; i -= 1) {
            pad = pad.slice(4);
            lines.push(pad + "} finally {", pad + "    " + item(releases, i - 1), pad + "}");
        }
        lines.push(indent + "}");
        return lines.join("\n");
    }

    private protect(first: number, code: string): string {
        if (this.pending.length === first) return code;
        const actions = this.pending.splice(first);
        return "try { " + code + " } finally { " + actions.reverse().join(" ") + " }";
    }

    private statement(site: NodeRef, indent: string): string {
        if (this.depth >= 384) {
            this.plan.refuse("JS_LIMIT", "Statement nesting exceeds the Node emission limit", this.proc, site);
            return "";
        }
        this.depth += 1;
        const first = this.pending.length;
        const text = this.control(site, indent);
        this.depth -= 1;
        return this.protect(first, text);
    }

    private returned(site: NodeRef): string {
        const result = this.plan.homes.at(this.returnHome);
        if (!result.indirect) {
            const expression = this.expression(site, this.returnType);
            if (this.region === null || !this.ownedResult) return expression;
            const release = symbol(this.plan.program, this.plan, this.proc, site, this.returnType);
            if (release === null) return expression;
            return "(" + this.reserve(this.region, release) + " = " + expression + ")";
        }
        const address = this.address(site, false, true);
        if (address.key === null) return this.fail(site, "Mutable result needs a stable home");
        if (!result.dynamic && result.selector !== null) return address.withSetup(address.base);
        const base = this.temp();
        return "(" + address.setup + base + " = " + address.base + ", " + this.plan.prefix
            + "out[0] = " + address.key + ", " + base + ")";
    }

    private reserve(region: PendingResult, release: string): string {
        if (region.value === null) region.value = this.temp();
        region.release = release;
        return region.value;
    }

    private protectedStatement(site: NodeRef, indent: string): string {
        const parts = this.proc.node(site).value().children();
        const final = this.proc.node(parts.at(parts.count() - 1)).value().kind() === "Finally";
        const outer = this.region;
        if (final) this.region = new PendingResult();
        let result = "try " + this.statement(parts.at(0), indent);
        for (let i = 1; i < parts.count(); i += 1) {
            const clause = this.proc.node(parts.at(i)).value();
            const body = clause.children();
            const block = body.at(body.count() - 1);
            if (clause.kind() !== "Finally") {
                result += body.count() === 2 ? " catch (" + this.local(body.at(0)) + ") " : " catch ";
                result += this.statement(block, indent);
                continue;
            }
            // A return *from* this finalizer belongs to the enclosing region.
            const current = this.region;
            this.region = outer;
            if (current === null || current.value === null || current.release === null) {
                result += " finally " + this.statement(block, indent);
                continue;
            }
            const pending = current.value;
            const release = current.release;
            const pad = indent + "    ";
            const inner = pad + "    ";
            const lines = [" finally {", pad + "try {", inner + this.statement(block, inner)];
            if (outer !== null) lines.push(inner + this.reserve(outer, release) + " = " + pending + ";");
            lines.push(inner + pending + " = void 0;", pad + "} finally {",
                inner + "if (" + pending + " !== void 0) {",
                inner + "    " + release + "(" + pending + ");",
                inner + "    " + pending + " = void 0;", inner + "}", pad + "}", indent + "}");
            result += lines.join("\n");
        }
        return result;
    }

    private loop(use: CheckedUse, indent: string): string {
        const init = use.loopInitializer();
        const test = use.loopTest();
        const step = use.loopStep();
        const initial = init === null ? new Initializer("", true) : this.initializer(init);
        const cleanup = init === null ? null : this.localCleanup(init);
        const outside = !initial.inline || cleanup !== null;
        const first = this.pending.length;
        const condition = test === null ? "" : this.expression(test);
        const guard = this.pending.length === first ? null : this.protect(first, "if (!(" + condition + ")) break;");
        const update = step === null ? new Initializer("", true) : this.initializer(step);
        const pad = indent + (outside ? "    " : "") + (cleanup !== null ? "    " : "");
        const inside = pad + "    ";
        const prior = this.continueLabel;
        const label = update.inline ? null : this.plan.prefix + "step" + decimal(this.proc.node(use.node()).value().span().start());
        this.continueLabel = label;
        const expanded = guard !== null || label !== null;
        const body = this.statement(use.loopBody(), expanded ? inside : pad);
        this.continueLabel = prior;
        const check = guard === null ? condition : "";
        const head = this.proc.node(use.node()).value().kind() === "While" ? "while (" + (check || "true") + ")"
            : "for (" + (outside ? "" : initial.text) + "; " + check + "; " + (update.inline ? update.text : "") + ")";
        let loop = head + " ";
        if (!expanded) loop += body;
        else {
            loop += "{\n";
            if (guard !== null) loop += inside + guard + "\n";
            loop += inside + (label === null ? "" : label + ": ") + body + "\n";
            if (!update.inline) loop += inside + update.text + "\n";
            loop += pad + "}";
        }
        if (!outside) return loop;
        const start = "{\n" + indent + "    " + initial.text + (initial.inline ? ";" : "") + "\n";
        if (cleanup === null) return start + pad + loop + "\n" + indent + "}";
        return start + indent + "    try {\n" + pad + loop + "\n" + indent + "    } finally {\n"
            + pad + cleanup + "\n" + indent + "    }\n" + indent + "}";
    }

    private control(site: NodeRef, indent: string): string {
        const node = this.proc.node(site).value();
        const syntax = node.kind();
        if (syntax === "Block") return this.block(site, indent);
        const use = this.use(site);
        const role = use.kind();
        const parts = node.children();
        if (role === "Return") {
            if (parts.count() === 0) return !this.nested && this.proc.constructorBody ? "return " + this.receiver + ";" : "return;";
            return "return " + this.returned(parts.at(0)) + ";";
        }
        if (role === "Yield") return "yield " + this.expression(parts.at(0), this.returnType) + ";";
        if (role === "Throw") return "throw " + this.expression(parts.at(0)) + ";";
        if (role === "Break") return "break;";
        if (role === "Continue") return this.continueLabel === null ? "continue;" : "break " + this.continueLabel + ";";
        if (role === "Branch" && syntax === "If") {
            const first = this.pending.length;
            let test = this.expression(parts.at(0));
            const scoped = this.pending.length !== first;
            const pad = scoped ? indent + "    " : indent;
            let start = "";
            if (scoped) {
                const saved = this.temp();
                start = "{\n" + pad + this.protect(first, saved + " = " + test + ";") + "\n" + pad;
                test = saved;
            }
            const then = this.statement(parts.at(1), pad);
            const other = parts.count() === 3 ? " else " + this.statement(parts.at(2), pad) : "";
            return start + "if (" + test + ") " + then + other + (scoped ? "\n" + indent + "}" : "");
        }
        if (role === "Branch" && (syntax === "While" || syntax === "For")) return this.loop(use, indent);
        if (role === "Try") return this.protectedStatement(site, indent);
        if (role === "Discard" || role === "DeclareLocal" || role === "BindLocal") {
            const initial = this.initializer(site);
            return initial.text + (initial.inline ? ";" : "");
        }
        return this.fail(site, "Unsupported statement " + role);
    }

    private preamble(setup: string[]): string {
        if (this.keyBuffer) setup.push("const " + this.plan.prefix + "keys = [];");
        const declaration = this.scratch.declaration();
        if (declaration !== "") setup.push(declaration);
        return setup.length === 0 ? "" : "\n    " + setup.join("\n    ");
    }

    render(): string {
        const entry = this.proc.entry.value();
        const mode = this.proc.declaration.value().functionKind();
        if (mode !== "Ordinary") this.returnType = this.plan.type(this.proc.signature.value().resultType()).value().typeArgument(0);
        const args: string[] = [];
        const setup: string[] = [];
        if (this.proc.receiver) {
            args.push(this.receiver);
            const home = this.plan.homes.at(this.proc.receiverHome);
            if (home.indirect && (home.dynamic || home.selector === null)) args.push(this.plan.prefix + "receiverKey");
        }
        if (this.proc.constructorBody) {
            const owner = entry.containingType();
            if (owner === null) return this.fail(entry.functionNode(), "Missing constructor class");
            const layout = this.plan.type(owner).value();
            let initial = "{}";
            for (let i = 0; i < layout.fieldCount(); i += 1) {
                if (this.plan.declaration(layout.fieldAt(i)).value().name() === "__proto__") initial = '{ ["__proto__"]: void 0 }';
            }
            setup.push("const " + this.receiver + " = " + initial + ";");
            const drop = symbol(this.plan.program, this.plan, this.proc, entry.functionNode(), owner);
            if (drop !== null) {
                let construction = new Construction(this.plan.prefix, this.receiver, drop);
                for (let i = 0; i < layout.fieldCount(); i += 1) {
                    const field = this.plan.declaration(layout.fieldAt(i)).value();
                    const storage = layout.fieldType(i);
                    const release = storage !== null && field.fieldAccess() === "Value"
                        ? symbol(this.plan.program, this.plan, this.proc, entry.functionNode(), storage) : null;
                    construction.add(field.name(), release);
                }
                this.construction = construction;
            }
        }
        for (let i = 0; i < this.proc.parameters.length; i += 1) {
            const name = input(this.plan, this.proc, i);
            const home = this.plan.homes.at(item(this.proc.homes, i));
            args.push(name);
            if (home.indirect && (home.dynamic || home.selector === null)) args.push(this.selector(i));
            if (this.proc.boxedParameter(i)) setup.push(name + " = [" + name + "];");
        }
        const result = this.plan.homes.at(this.proc.result);
        if (result.indirect && (result.dynamic || result.selector === null)) args.push(this.plan.prefix + "out");
        let body = this.statement(entry.body(), "");
        if (this.construction !== null) body = this.construction.protect(body, setup);
        const lead = this.preamble(setup);
        const tail = this.proc.constructorBody ? "    return " + this.receiver + ";\n" : "";
        const content = "{" + lead + body.slice(1, -1) + tail + "}";
        const parameters = args.join(", ");
        if (mode === "Ordinary") return "function " + this.proc.name + "(" + parameters + ") " + content;
        const frame = this.plan.prefix + "frame";
        if (mode === "Generator") return deferred(this.proc.name, parameters, content, frame, null, null);
        const release = symbol(this.plan.program, this.plan, this.proc, entry.functionNode(), this.returnType);
        const start = this.plan.output(this.proc).helpers.define("startTask", "frame, release", taskSource());
        return deferred(this.proc.name, parameters, content, frame, start, release);
    }
}
