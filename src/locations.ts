import { prepare } from "./release.js";
import { Error, type mut, type origins, type uint32 } from "./platform/core.js";
import { item, type List, appendRow, createList, popRow, rowCount } from "./platform/rows.js";
import type { CheckedUse, NodeRef } from "@tsonic/host";
import { ungroup, type Plan, type Procedure } from "./plan.js";
import { concat, quote } from "./text.js";

export function parameter(use: CheckedUse): uint32 {
    const index = use.parameterPosition();
    if (index === null) throw new Error("Missing checked parameter position");
    return index;
}

export function resultHome(plan: mut<Plan>, use: CheckedUse): uint32 | null {
    const role = use.kind();
    if (role === "SourceCall" || (role === "MethodCall" && use.endpoint() === "SourceEndpoint")) {
        return item(plan.entries, plan.require(use.entry())).result;
    }
    if (role !== "ValueCall" && role !== "ExternalCall" && role !== "MethodCall") return null;
    if (plan.type(use.callableType()).value().resultAccess() !== "Mut") return null;
    const slot = plan.homes.create();
    return plan.homes.variable(slot);
}

function incomingHome(plan: mut<Plan>, proc: Procedure, actual: CheckedUse): uint32 | null {
    const role = actual.kind();
    if (role === "FieldRead" || role === "FieldPlace") {
        return actual.fieldAccess() === "Mut" ? plan.grant(actual.declaration()) : null;
    }
    if (role === "LocalRead" || role === "LocalPlace") {
        return actual.localAccess() === "Mut" ? proc.loan(plan.homes, actual.local()) : null;
    }
    if (role === "Receiver") return proc.receiverHome;
    if (role === "ParameterRead" || role === "ParameterPlace") {
        const index = parameter(actual);
        return proc.signature.value().parameterAccess(index) === "MutArgument" ? item(proc.homes, index) : null;
    }
    return resultHome(plan, actual);
}

class Connection {
    readonly caller: uint32;
    readonly site: origins<NodeRef, NodeRef>;
    readonly formal: uint32;
    readonly capture: uint32 | null;

    constructor(caller: uint32, NodeRef: NodeRef, formal: uint32, capture: uint32 | null) {
        this.caller = caller;
        this.site = NodeRef;
        this.formal = formal;
        this.capture = capture;
    }
}

export function taggedPayload(plan: Plan, use: CheckedUse): boolean {
    const role = use.kind();
    return (role === "LocalRead" || role === "LocalPlace" || role === "FieldRead" || role === "FieldPlace"
        || role === "IndexRead" || role === "IndexPlace" || role === "ParameterRead" || role === "ParameterPlace")
        && plan.unions.tagged(plan.program, use.storageType()) && plan.type(use.type()).value().kind() !== "Union";
}

function connect(plan: mut<Plan>, proc: Procedure, scope: uint32 | null, source: NodeRef, target: uint32, links: mut<List<Connection>>, payload: boolean): void {
    let pending = createList<NodeRef>();
    appendRow(pending, source);
    while (rowCount(pending) !== 0) {
        const use = ungroup(plan, proc, popRow(pending)).value();
        if (use.kind() === "Conditional") {
            const arms = proc.node(use.node()).value().children();
            appendRow(pending, arms.at(1));
            appendRow(pending, arms.at(2));
        } else if (payload && taggedPayload(plan, use)) plan.homes.include(target, quote("value"));
        else {
            const capture = scope === null ? null
                : proc.environments.find(plan.program, proc.source.value(), proc.entry.value().context(), scope, use.node());
            const incoming = capture === null ? incomingHome(plan, proc, use) : null;
            if (incoming !== null) plan.homes.connect(incoming, target);
            else appendRow(links, new Connection(proc.id, use.node(), target, capture));
        }
    }
}

function retain(plan: mut<Plan>, proc: Procedure, input: CheckedUse): string | null {
    const kind = input.kind();
    if (kind === "PayloadRead" || kind === "PayloadPlace") return quote("value");
    if (kind === "FieldPlace" || kind === "FieldRead") return quote(plan.declaration(input.declaration()).value().name());
    if (kind === "IndexPlace" || kind === "IndexRead") return null;
    if (kind === "LocalPlace" || kind === "LocalRead") {
        if (input.localAccess() !== "Value") return null;
        proc.box(input.local());
        return "0";
    }
    if (kind === "ParameterPlace" || kind === "ParameterRead") {
        proc.boxParameter(parameter(input));
        return "0";
    }
    return null;
}

function indirect(plan: mut<Plan>, proc: Procedure): void {
    if (proc.signature.value().resultAccess() === "Mut") plan.homes.variable(proc.result);
    for (let i: uint32 = 0; i < rowCount(proc.homes); i += 1) {
        if (proc.signature.value().parameterAccess(i) === "MutArgument") plan.homes.variable(item(proc.homes, i));
    }
}

function discover(plan: mut<Plan>, proc: Procedure, links: mut<List<Connection>>): void {
    for (let i: uint32 = 0; i < rowCount(proc.homes); i += 1) {
        if (proc.signature.value().parameterAccess(i) !== "MutArgument") continue;
        const kind = plan.type(proc.signature.value().parameterType(i)).value().kind();
        const home = item(proc.homes, i);
        if (kind !== "Nominal" && kind !== "FixedArray") plan.homes.require(home);
    }
    if (proc.exported && proc.signature.value().resultAccess() === "Mut") plan.homes.variable(proc.result);
    let pending = createList<NodeRef>();
    appendRow(pending, proc.entry.value().body());
    for (let i: uint32 = 0; i < rowCount(proc.parameterSites); i += 1) appendRow(pending, item(proc.parameterSites, i));
    if (proc.declaration.value().functionKind() === "Async") {
        const result = plan.type(proc.signature.value().resultType()).value().typeArgument(0);
        prepare(plan.program, plan, proc, proc.entry.value().functionNode(), result);
    }
    const owner = proc.entry.value().containingType();
    if (owner !== null && (proc.constructorBody || plan.use(proc, proc.entry.value().functionNode()).value().releaseKind() !== null)) {
        prepare(plan.program, plan, proc, proc.entry.value().functionNode(), owner);
    }
    let arrows = createList<NodeRef>();
    while (rowCount(pending) !== 0 && plan.diagnostic === null) {
        const site = popRow(pending);
        const node = proc.node(site).value();
        while (rowCount(arrows) > 0 && proc.node(item(arrows, rowCount(arrows) - 1)).value().span().end() <= node.span().start()) popRow(arrows);
        const enclosing = rowCount(arrows) === 0 ? null : item(arrows, rowCount(arrows) - 1);
        let scope = enclosing === null ? null : proc.environment(enclosing);
        const checked = plan.program.use(site, proc.entry.value().context());
        if (checked.ok()) {
            const use = checked.value();
            const role = use.kind();
            if (role === "Closure") {
                appendRow(arrows, site);
                if (use.captureCount() !== 0 && use.captureGrant(0) === "Owned") {
                    let cleanup = false;
                    for (let i: uint32 = 0; i < use.captureCount(); i += 1) {
                        if (prepare(plan.program, plan, proc, site, use.captureStorage(i))) cleanup = true;
                    }
                    scope = proc.environments.create(plan.prefix, node.span().start(), use, scope, cleanup);
                }
                if (scope !== null) proc.environments.associate(site, scope);
                const signature = plan.type(use.type()).value();
                const children = node.children();
                for (let i: uint32 = 0; i < signature.parameterCount(); i += 1) {
                    if (signature.parameterAccess(i) === "MutArgument") plan.homes.variable(proc.loan(plan.homes, children.at(i)));
                }
                if (signature.resultAccess() === "Mut") {
                    const home = plan.homes.variable(proc.loan(plan.homes, site));
                    const body = children.at(children.count() - 1);
                    if (proc.node(body).value().kind() !== "Block") connect(plan, proc, scope, body, home, links, true);
                }
            }
            const supply = use.interfaceDelivery();
            if (supply !== null) {
                if (!supply.closed()) {
                    plan.refuse("JS_OPERATION", "Open interface delivery", proc, site);
                    return;
                }
                for (let slot: uint32 = 0; slot < supply.slotCount(); slot += 1) {
                    plan.slot(supply.requirementAt(slot));
                    indirect(plan, item(plan.entries, plan.require(supply.implementationAt(slot))));
                }
                prepare(plan.program, plan, proc, site, supply.sourceType());
            }
            if (role === "Comptime" || role === "StaticRead" || role === "ConstantRead") continue;
            if (role === "OperatorUpdate" || role === "Compound") {
                const destination = ungroup(plan, proc, node.children().at(0)).value();
                if (use.updatePlace() !== "Payload" || !taggedPayload(plan, destination)) {
                    const home = incomingHome(plan, proc, destination);
                    if (home !== null) plan.homes.require(home);
                }
            }
            if (role === "ReplaceParameter" || role === "ConditionalParameterWrite" || role === "InitializeParameter") {
                const index = parameter(use);
                if (proc.signature.value().parameterAccess(index) === "MutArgument") plan.homes.require(item(proc.homes, index));
            }
            if ((role === "InitializeField" || role === "ConditionalFieldWrite" || role === "ReplaceField")
                && use.fieldAccess() === "Mut") {
                const home = plan.grant(use.declaration());
                const fields = node.children();
                const place = ungroup(plan, proc, fields.at(0)).value();
                if (place.fieldInstallation() === "Mut") {
                    const kind = plan.type(place.storageType()).value().kind();
                    if (kind !== "Nominal" && kind !== "FixedArray") plan.homes.require(home);
                    connect(plan, proc, scope, fields.at(1), home, links, true);
                } else plan.homes.require(home);
            }
            if (role === "BindLocal" && use.localAccess() === "Mut") {
                const children = proc.node(site).value().children();
                const home = proc.loan(plan.homes, site);
                const kind = plan.type(use.type()).value().kind();
                if (kind !== "Nominal" && kind !== "FixedArray") plan.homes.require(home);
                connect(plan, proc, scope, children.at(children.count() - 1), home, links, true);
            }
            if ((role === "ReplaceLocal" || role === "ConditionalLocalWrite") && use.localAccess() === "Mut") {
                plan.homes.require(proc.loan(plan.homes, use.local()));
            }
            if (role === "Return" && rowCount(arrows) > 0) {
                const home = proc.loan(plan.homes, item(arrows, rowCount(arrows) - 1));
                if (plan.homes.at(home).indirect) connect(plan, proc, scope, node.children().at(0), home, links, true);
            } else if (role === "Return" && proc.signature.value().resultAccess() === "Mut") {
                const kind = plan.type(proc.signature.value().resultType()).value().kind();
                if (kind !== "Nominal" && kind !== "FixedArray") plan.homes.require(proc.result);
                connect(plan, proc, scope, proc.node(site).value().children().at(0), proc.result, links, true);
            }
            if (role === "ExternalCall" || role === "ExternalValue") plan.provider(proc, use);
            if (role === "FunctionValue") indirect(plan, item(plan.entries, plan.require(use.entry())));
            if (role === "ValueCall" || role === "ExternalCall" || (role === "MethodCall" && use.endpoint() === "InterfaceEndpoint")) {
                for (let i: uint32 = 0; i < use.argumentCount(); i += 1) {
                    if (use.argumentAccess(i) !== "MutArgument") continue;
                    const slot = plan.homes.create();
                    const home = plan.homes.variable(slot);
                    connect(plan, proc, scope, use.argumentAt(i), home, links, use.argumentPlace(i) === "Payload");
                }
            } else if (role === "SourceCall" || role === "MethodCall" || role === "OperatorCall" || role === "OperatorUpdate"
                || (role === "Construct" && use.initializer() !== null)) {
                if (role === "MethodCall" && use.endpoint() !== "SourceEndpoint") {
                    plan.refuse("JS_OPERATION", concat("Unresolved method delivery ", use.endpoint()), proc, site);
                    return;
                }
                const callee = item(plan.entries, plan.require(use.entry()));
                if (role === "MethodCall" && use.receiverAccess() === "Mut") {
                    const receiver = use.receiver();
                    if (receiver !== null) connect(plan, proc, scope, receiver, callee.receiverHome, links, use.receiverPlace() === "Payload");
                }
                for (let index: uint32 = 0; index < use.argumentCount(); index += 1) {
                    if (use.argumentAccess(index) === "MutArgument") {
                        connect(plan, proc, scope, use.argumentAt(index), item(callee.homes, index), links, use.argumentPlace(index) === "Payload");
                    }
                }
            }
            if (use.releaseKind() !== null) {
                prepare(plan.program, plan, proc, site, use.releaseStorage());
            }
        }
        const children = proc.node(site).value().children();
        for (let i = children.count(); i > 0; i -= 1) appendRow(pending, children.at(i - 1));
    }
}

export function planLocations(plan: mut<Plan>): void {
    let links = createList<Connection>();
    for (let i: uint32 = 0; i < rowCount(plan.entries) && plan.diagnostic === null; i += 1) {
        discover(plan, item(plan.entries, i), links);
    }
    plan.homes.propagateAddresses();
    for (let i: uint32 = 0; i < rowCount(plan.entries); i += 1) {
        const proc = item(plan.entries, i);
        if (!proc.exported) continue;
        for (let j: uint32 = 0; j < rowCount(proc.homes); j += 1) {
            const slot = item(proc.homes, j);
            if (plan.homes.at(slot).indirect) plan.homes.include(slot, "0");
        }
    }
    for (let i: uint32 = 0; i < rowCount(links); i += 1) {
        const edge = item(links, i);
        if (!plan.homes.at(edge.formal).indirect) continue;
        const proc = item(plan.entries, edge.caller);
        if (edge.capture !== null) {
            proc.environments.box(edge.capture);
            plan.homes.include(edge.formal, "0");
        } else {
            const selector = retain(plan, proc, plan.use(proc, edge.site).value());
            plan.homes.include(edge.formal, selector);
        }
    }
    plan.homes.propagateSelectors();
}
