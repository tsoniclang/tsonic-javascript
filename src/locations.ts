import { item } from "./platform/rows.js";
import type { CheckedUse, NodeRef } from "@tsonic/host";
import { Home, ungroup, type Plan, type Procedure } from "./plan.js";
import { quote } from "./text.js";

export function parameter(use: CheckedUse): number {
    const index = use.parameterPosition();
    if (index === null) throw new Error("Missing checked parameter position");
    return index;
}

export function resultHome(plan: Plan, use: CheckedUse): Home | null {
    const role = use.kind();
    if (role === "SourceCall" || (role === "MethodCall" && use.endpoint() === "SourceEndpoint")) {
        return plan.require(use.entry()).result;
    }
    if (role !== "ValueCall" && role !== "ExternalCall" && role !== "MethodCall") return null;
    return plan.type(use.callableType()).resultAccess() === "Mut" ? variableHome(new Home()) : null;
}

function variableHome(home: Home): Home {
    home.indirect = true;
    home.dynamic = true;
    return home;
}

function incomingHome(plan: Plan, proc: Procedure, actual: CheckedUse): Home | null {
    const role = actual.kind();
    if (role === "FieldRead" || role === "FieldPlace") {
        return actual.fieldAccess() === "Mut" ? plan.grant(actual.declaration()) : null;
    }
    if (role === "LocalRead" || role === "LocalPlace") {
        return actual.localAccess() === "Mut" ? proc.loan(actual.local()) : null;
    }
    if (role === "Receiver") return proc.receiverHome;
    if (role === "ParameterRead" || role === "ParameterPlace") {
        const index = parameter(actual);
        return proc.signature.parameterAccess(index) === "MutArgument" ? item(proc.homes, index) : null;
    }
    return resultHome(plan, actual);
}

class Connection {
    readonly proc: Procedure;
    readonly actual: CheckedUse;
    readonly formal: Home;
    readonly incoming: Home | null;
    readonly capture: number | null;

    constructor(plan: Plan, proc: Procedure, actual: CheckedUse, formal: Home, scope: number | null) {
        this.proc = proc;
        this.actual = actual;
        this.formal = formal;
        this.capture = scope === null ? null : proc.environments.find(plan.program, proc.module.source, proc.entry.context(), scope, actual.node());
        this.incoming = this.capture === null ? incomingHome(plan, proc, actual) : null;
    }
}

export function taggedPayload(plan: Plan, use: CheckedUse): boolean {
    const role = use.kind();
    return (role === "LocalRead" || role === "LocalPlace" || role === "FieldRead" || role === "FieldPlace"
        || role === "IndexRead" || role === "IndexPlace" || role === "ParameterRead" || role === "ParameterPlace")
        && plan.unions.tagged(plan.program, use.storageType()) && plan.type(use.type()).kind() !== "Union";
}

function connect(plan: Plan, proc: Procedure, scope: number | null, source: NodeRef, target: Home, links: Connection[], payload = true): void {
    const pending = [source];
    while (pending.length !== 0) {
        const use = ungroup(plan, proc, item(pending, pending.length - 1));
        pending.pop();
        if (use.kind() === "Conditional") {
            const arms = proc.node(use.node()).children();
            pending.push(arms.at(1), arms.at(2));
        } else if (payload && taggedPayload(plan, use)) target.include(quote("value"));
        else links.push(new Connection(plan, proc, use, target, scope));
    }
}

function retain(plan: Plan, proc: Procedure, input: CheckedUse): string | null {
    const kind = input.kind();
    if (kind === "PayloadRead" || kind === "PayloadPlace") return quote("value");
    if (kind === "FieldPlace" || kind === "FieldRead") return quote(plan.declaration(input.declaration()).name());
    if (kind === "IndexPlace" || kind === "IndexRead") return null;
    if (kind === "LocalPlace" || kind === "LocalRead") {
        if (input.localAccess() !== "Value") return null;
        proc.box(input.local());
        return "0";
    }
    if (kind === "ParameterPlace" || kind === "ParameterRead") {
        proc.boxedParameters.add(parameter(input));
        return "0";
    }
    return null;
}

function indirect(proc: Procedure): void {
    if (proc.signature.resultAccess() === "Mut") variableHome(proc.result);
    for (let i = 0; i < proc.homes.length; i += 1) {
        if (proc.signature.parameterAccess(i) === "MutArgument") variableHome(item(proc.homes, i));
    }
}

function discover(plan: Plan, proc: Procedure, links: Connection[]): void {
    for (let i = 0; i < proc.homes.length; i += 1) {
        if (proc.signature.parameterAccess(i) !== "MutArgument") continue;
        const kind = plan.type(proc.signature.parameterType(i)).kind();
        const home = item(proc.homes, i);
        if (kind !== "Nominal" && kind !== "FixedArray") home.indirect = true;
    }
    if (proc.exported && proc.signature.resultAccess() === "Mut") variableHome(proc.result);
    const pending = [proc.entry.body(), ...proc.parameterSites];
    if (proc.declaration.functionKind() === "Async") {
        const result = plan.type(proc.signature.resultType()).typeArgument(0);
        proc.module.releases.prepare(plan, proc, proc.entry.functionNode(), result);
    }
    const owner = proc.entry.containingType();
    if (owner !== null && (proc.constructorBody || plan.use(proc, proc.entry.functionNode()).releaseKind() !== null)) {
        proc.module.releases.prepare(plan, proc, proc.entry.functionNode(), owner);
    }
    const arrows: NodeRef[] = [];
    while (pending.length !== 0 && plan.diagnostic === null) {
        const site = pending.pop();
        if (site === undefined) throw new Error("Missing pending site");
        const node = proc.node(site);
        while (arrows.length > 0 && proc.node(item(arrows, arrows.length - 1)).span().end() <= node.span().start()) arrows.pop();
        const enclosing = arrows.length === 0 ? null : item(arrows, arrows.length - 1);
        let scope = enclosing === null ? null : proc.environment(enclosing);
        const checked = plan.program.use(site, proc.entry.context());
        if (checked.ok()) {
            const use = checked.value();
            const role = use.kind();
            if (role === "Closure") {
                arrows.push(site);
                if (use.captureCount() !== 0 && use.captureGrant(0) === "Owned") {
                    let cleanup = false;
                    for (let i = 0; i < use.captureCount(); i += 1) {
                        if (proc.module.releases.prepare(plan, proc, site, use.captureStorage(i))) cleanup = true;
                    }
                    scope = proc.environments.create(plan.prefix, node.span().start(), use, scope, cleanup);
                }
                if (scope !== null) proc.environments.associate(site, scope);
                const signature = plan.type(use.type());
                const children = node.children();
                for (let i = 0; i < signature.parameterCount(); i += 1) {
                    if (signature.parameterAccess(i) === "MutArgument") variableHome(proc.loan(children.at(i)));
                }
                if (signature.resultAccess() === "Mut") {
                    const home = variableHome(proc.loan(site));
                    const body = children.at(children.count() - 1);
                    if (proc.node(body).kind() !== "Block") connect(plan, proc, scope, body, home, links);
                }
            }
            const supply = use.interfaceDelivery();
            if (supply !== null) {
                if (!supply.closed()) {
                    plan.refuse("JS_OPERATION", "Open interface delivery", proc, site);
                    return;
                }
                for (let slot = 0; slot < supply.slotCount(); slot += 1) {
                    plan.slot(supply.requirementAt(slot));
                    indirect(plan.require(supply.implementationAt(slot)));
                }
                proc.module.releases.prepare(plan, proc, site, supply.sourceType());
            }
            if (role === "Comptime" || role === "StaticRead" || role === "ConstantRead") continue;
            if (role === "OperatorUpdate" || role === "Compound") {
                const destination = ungroup(plan, proc, node.children().at(0));
                if (use.updatePlace() !== "Payload" || !taggedPayload(plan, destination)) {
                    const home = incomingHome(plan, proc, destination);
                    if (home !== null) home.indirect = true;
                }
            }
            if (role === "ReplaceParameter" || role === "ConditionalParameterWrite" || role === "InitializeParameter") {
                const index = parameter(use);
                if (proc.signature.parameterAccess(index) === "MutArgument") item(proc.homes, index).indirect = true;
            }
            if ((role === "InitializeField" || role === "ConditionalFieldWrite" || role === "ReplaceField")
                && use.fieldAccess() === "Mut") {
                const home = plan.grant(use.declaration());
                const fields = node.children();
                const place = ungroup(plan, proc, fields.at(0));
                if (place.fieldInstallation() === "Mut") {
                    const kind = plan.type(place.storageType()).kind();
                    if (kind !== "Nominal" && kind !== "FixedArray") home.indirect = true;
                    connect(plan, proc, scope, fields.at(1), home, links);
                } else home.indirect = true;
            }
            if (role === "BindLocal" && use.localAccess() === "Mut") {
                const children = proc.node(site).children();
                const home = proc.loan(site);
                const kind = plan.type(use.type()).kind();
                if (kind !== "Nominal" && kind !== "FixedArray") home.indirect = true;
                connect(plan, proc, scope, children.at(children.count() - 1), home, links);
            }
            if ((role === "ReplaceLocal" || role === "ConditionalLocalWrite") && use.localAccess() === "Mut") {
                proc.loan(use.local()).indirect = true;
            }
            if (role === "Return" && arrows.length > 0) {
                const home = proc.loan(item(arrows, arrows.length - 1));
                if (home.indirect) connect(plan, proc, scope, node.children().at(0), home, links);
            } else if (role === "Return" && proc.signature.resultAccess() === "Mut") {
                const kind = plan.type(proc.signature.resultType()).kind();
                if (kind !== "Nominal" && kind !== "FixedArray") proc.result.indirect = true;
                connect(plan, proc, scope, proc.node(site).children().at(0), proc.result, links);
            }
            if (role === "ExternalCall" || role === "ExternalValue") plan.provider(proc, use);
            if (role === "FunctionValue") indirect(plan.require(use.entry()));
            if (role === "ValueCall" || role === "ExternalCall" || (role === "MethodCall" && use.endpoint() === "InterfaceEndpoint")) {
                for (let i = 0; i < use.argumentCount(); i += 1) {
                    if (use.argumentAccess(i) !== "MutArgument") continue;
                    const home = variableHome(new Home());
                    connect(plan, proc, scope, use.argumentAt(i), home, links, use.argumentPlace(i) === "Payload");
                }
            } else if (role === "SourceCall" || role === "MethodCall" || role === "OperatorCall" || role === "OperatorUpdate"
                || (role === "Construct" && use.initializer() !== null)) {
                if (role === "MethodCall" && use.endpoint() !== "SourceEndpoint") {
                    plan.refuse("JS_OPERATION", "Unresolved method delivery " + use.endpoint(), proc, site);
                    return;
                }
                const callee = plan.require(use.entry());
                if (role === "MethodCall" && use.receiverAccess() === "Mut") {
                    const receiver = use.receiver();
                    if (receiver !== null) connect(plan, proc, scope, receiver, callee.receiverHome, links, use.receiverPlace() === "Payload");
                }
                for (let index = 0; index < use.argumentCount(); index += 1) {
                    if (use.argumentAccess(index) === "MutArgument") {
                        connect(plan, proc, scope, use.argumentAt(index), item(callee.homes, index), links, use.argumentPlace(index) === "Payload");
                    }
                }
            }
            if (use.releaseKind() !== null) {
                proc.module.releases.prepare(plan, proc, site, use.releaseStorage());
            }
        }
        const children = proc.node(site).children();
        for (let i = children.count(); i > 0; i -= 1) pending.push(children.at(i - 1));
    }
}

// A whole-value replacement requires its caller's address through every forwarding
// edge. A receiver whose fields alone are modified can travel directly.
export function planLocations(plan: Plan): void {
    const links: Connection[] = [];
    for (let i = 0; i < plan.entries.length && plan.diagnostic === null; i += 1) {
        discover(plan, item(plan.entries, i), links);
    }
    const upstream = new Map<Home, Home[]>();
    const pending: Home[] = [];
    for (const edge of links) {
        if (edge.incoming === null) continue;
        let callers = upstream.get(edge.formal);
        if (callers === undefined) {
            callers = [];
            upstream.set(edge.formal, callers);
            if (edge.formal.indirect) pending.push(edge.formal);
        }
        callers.push(edge.incoming);
    }
    while (pending.length !== 0) {
        const current = pending.pop();
        if (current === undefined) throw new Error("Missing address work");
        const callers = upstream.get(current);
        if (callers === undefined) continue;
        for (const caller of callers) {
            if (!caller.indirect) {
                caller.indirect = true;
                pending.push(caller);
            }
        }
    }
    for (const proc of plan.entries) {
        if (proc.exported) for (const home of proc.homes) if (home.indirect) home.include("0");
    }
    const downstream = new Map<Home, Home[]>();
    for (const edge of links) {
        if (!edge.formal.indirect) continue;
        if (edge.capture !== null) {
            edge.proc.environments.box(edge.capture);
            edge.formal.include("0");
        } else if (edge.incoming === null) edge.formal.include(retain(plan, edge.proc, edge.actual));
        else {
            const targets = downstream.get(edge.incoming);
            if (targets === undefined) downstream.set(edge.incoming, [edge.formal]);
            else targets.push(edge.formal);
        }
    }
    // A selector goes from unknown to a single key to varying at most once.
    for (const source of downstream.keys()) pending.push(source);
    while (pending.length > 0) {
        const source = pending.pop();
        if (source === undefined || (!source.dynamic && source.selector === null)) continue;
        const targets = downstream.get(source);
        if (targets === undefined) continue;
        for (const target of targets) {
            if (target.dynamic || (!source.dynamic && target.selector === source.selector)) continue;
            target.include(source.dynamic ? null : source.selector);
            pending.push(target);
        }
    }
}
