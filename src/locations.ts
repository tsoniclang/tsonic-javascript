import type { NodeESM } from "./project.js";
import { prepare } from "./release.js";
import { Error, type mut, type uint32 } from "./platform/core.js";
import { editRow, item, type List, appendRow, createList, popRow, rowCount } from "./platform/rows.js";
import type { CheckedProgram, CheckedUse, NodeRef } from "@tsonic/host";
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
        const id = plan.require(use.entry());
        return item(plan.entries, id).result;
    }
    if (role !== "ValueCall" && role !== "ExternalCall" && role !== "MethodCall") return null;
    if (plan.type(use.callableType()).value().resultAccess() !== "Mut") return null;
    const slot = plan.homes.create();
    return plan.homes.variable(slot);
}

function incomingHome(plan: mut<Plan>, id: uint32, actual: CheckedUse): uint32 | null {
    const role = actual.kind();
    if (role === "FieldRead" || role === "FieldPlace") {
        return actual.fieldAccess() === "Mut" ? plan.grant(actual.declaration()) : null;
    }
    if (role === "LocalRead" || role === "LocalPlace") {
        return actual.localAccess() === "Mut" ? editRow(plan.entries, id).loan(plan.program, plan.homes, actual.local()) : null;
    }
    if (role === "Receiver") return item(plan.entries, id).receiverHome;
    if (role === "ParameterRead" || role === "ParameterPlace") {
        const index = parameter(actual);
        const proc = item(plan.entries, id);
        return plan.program.type(proc.signature).value().parameterAccess(index) === "MutArgument" ? item(proc.homes, index) : null;
    }
    return resultHome(plan, actual);
}

class Connection {
    readonly caller: uint32;
    readonly site: NodeRef;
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

function connect(program: CheckedProgram, plan: mut<Plan>, id: uint32, scope: uint32 | null, source: NodeRef, target: uint32, links: mut<List<Connection>>, payload: boolean): void {
    let pending = createList<NodeRef>();
    appendRow(pending, source);
    while (rowCount(pending) !== 0) {
        const grouped = ungroup(program, item(plan.entries, id), popRow(pending));
        const use = grouped.value();
        if (use.kind() === "Conditional") {
            const unit = program.source(item(plan.entries, id).source);
            const row = unit.value().node(use.node());
            const arms = row.value().children();
            appendRow(pending, arms.at(1));
            appendRow(pending, arms.at(2));
        } else if (payload && taggedPayload(plan, use)) plan.homes.include(target, quote("value"));
        else {
            const proc = item(plan.entries, id);
            const capture = scope === null ? null
                : proc.environments.find(program, program.source(proc.source).value(), proc.context, scope, use.node());
            const incoming = capture === null ? incomingHome(plan, id, use) : null;
            if (incoming !== null) plan.homes.connect(incoming, target);
            else appendRow(links, new Connection(id, use.node(), target, capture));
        }
    }
}

function retain(program: CheckedProgram, proc: mut<Procedure>, input: CheckedUse): string | null {
    const kind = input.kind();
    if (kind === "PayloadRead" || kind === "PayloadPlace") return quote("value");
    if (kind === "FieldPlace" || kind === "FieldRead") return quote(program.declaration(input.declaration()).value().name());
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

function indirect(plan: mut<Plan>, id: uint32): void {
    const proc = item(plan.entries, id);
    if (plan.program.type(proc.signature).value().resultAccess() === "Mut") plan.homes.variable(proc.result);
    for (let i: uint32 = 0; i < rowCount(proc.homes); i += 1) {
        if (plan.program.type(proc.signature).value().parameterAccess(i) === "MutArgument") plan.homes.variable(item(proc.homes, i));
    }
}

function discover(program: CheckedProgram, options: NodeESM, plan: mut<Plan>, id: uint32, links: mut<List<Connection>>): void {
    const proc = item(plan.entries, id);
    const entry = program.entry(proc.ref);
    const declaration = program.declaration(entry.value().declaration());
    const unit = program.source(declaration.value().module());
    const signatureRead = program.type(entry.value().callableType());
    const signature = signatureRead.value();
    const resultSlot = proc.result;
    const constructing = proc.constructorBody;
    for (let i: uint32 = 0; i < rowCount(proc.homes); i += 1) {
        if (signature.parameterAccess(i) !== "MutArgument") continue;
        const kind = plan.type(signature.parameterType(i)).value().kind();
        const home = item(proc.homes, i);
        if (kind !== "Nominal" && kind !== "FixedArray") plan.homes.require(home);
    }
    if (proc.exported && signature.resultAccess() === "Mut") plan.homes.variable(resultSlot);
    let pending = createList<NodeRef>();
    appendRow(pending, entry.value().body());
    for (let i: uint32 = 0; i < rowCount(proc.parameterSites); i += 1) appendRow(pending, item(proc.parameterSites, i));
    if (declaration.value().functionKind() === "Async") {
        const type = program.type(signature.resultType());
        const result = type.value().typeArgument(0);
        prepare(program, plan, id, entry.value().functionNode(), result);
    }
    const owner = entry.value().containingType();
    if (owner !== null && (constructing || program.use(entry.value().functionNode(), entry.value().context()).value().releaseKind() !== null)) {
        prepare(program, plan, id, entry.value().functionNode(), owner);
    }
    let arrows = createList<NodeRef>();
    while (rowCount(pending) !== 0 && plan.diagnostic === null) {
        const site = popRow(pending);
        const source = unit.value().node(site);
        const node = source.value();
        while (rowCount(arrows) > 0 && unit.value().node(item(arrows, rowCount(arrows) - 1)).value().span().end() <= node.span().start()) popRow(arrows);
        const enclosing = rowCount(arrows) === 0 ? null : item(arrows, rowCount(arrows) - 1);
        let scope = enclosing === null ? null : item(plan.entries, id).environment(enclosing);
        const checked = program.use(site, entry.value().context());
        if (checked.ok()) {
            const use = checked.value();
            const role = use.kind();
            if (role === "Closure") {
                appendRow(arrows, site);
                if (use.captureCount() !== 0 && use.captureGrant(0) === "Owned") {
                    let cleanup = false;
                    for (let i: uint32 = 0; i < use.captureCount(); i += 1) {
                        if (prepare(program, plan, id, site, use.captureStorage(i))) cleanup = true;
                    }
                    scope = editRow(plan.entries, id).environments.create(plan.prefix, node.span().start(), use, scope, cleanup);
                }
                if (scope !== null) editRow(plan.entries, id).environments.associate(site, scope);
                const callable = program.type(use.type());
                const arrowSignature = callable.value();
                const children = node.children();
                for (let i: uint32 = 0; i < arrowSignature.parameterCount(); i += 1) {
                    if (arrowSignature.parameterAccess(i) === "MutArgument") {
                        const slot = editRow(plan.entries, id).loan(plan.program, plan.homes, children.at(i));
                        plan.homes.variable(slot);
                    }
                }
                if (arrowSignature.resultAccess() === "Mut") {
                    const home = editRow(plan.entries, id).loan(plan.program, plan.homes, site);
                    plan.homes.variable(home);
                    const body = children.at(children.count() - 1);
                    if (unit.value().node(body).value().kind() !== "Block") connect(program, plan, id, scope, body, home, links, true);
                }
            }
            const supply = use.interfaceDelivery();
            if (supply !== null) {
                if (!supply.closed()) {
                    plan.refuse("JS_OPERATION", "Open interface delivery", id, site);
                    return;
                }
                for (let slot: uint32 = 0; slot < supply.slotCount(); slot += 1) {
                    plan.slot(supply.requirementAt(slot));
                    const indirectId = plan.require(supply.implementationAt(slot));
                    indirect(plan, indirectId);
                }
                prepare(program, plan, id, site, supply.sourceType());
            }
            if (role === "Comptime" || role === "StaticRead" || role === "ConstantRead") continue;
            if (role === "OperatorUpdate" || role === "Compound") {
                const target = ungroup(program, item(plan.entries, id), node.children().at(0));
                const destination = target.value();
                if (use.updatePlace() !== "Payload" || !taggedPayload(plan, destination)) {
                    const home = incomingHome(plan, id, destination);
                    if (home !== null) plan.homes.require(home);
                }
            }
            if (role === "ReplaceParameter" || role === "ConditionalParameterWrite" || role === "InitializeParameter") {
                const index = parameter(use);
                if (signature.parameterAccess(index) === "MutArgument") plan.homes.require(item(item(plan.entries, id).homes, index));
            }
            if ((role === "InitializeField" || role === "ConditionalFieldWrite" || role === "ReplaceField")
                && use.fieldAccess() === "Mut") {
                const home = plan.grant(use.declaration());
                const fields = node.children();
                const target = ungroup(program, item(plan.entries, id), fields.at(0));
                const place = target.value();
                if (place.fieldInstallation() === "Mut") {
                    const kind = plan.type(place.storageType()).value().kind();
                    if (kind !== "Nominal" && kind !== "FixedArray") plan.homes.require(home);
                    connect(program, plan, id, scope, fields.at(1), home, links, true);
                } else plan.homes.require(home);
            }
            if (role === "BindLocal" && use.localAccess() === "Mut") {
                const children = node.children();
                const home = editRow(plan.entries, id).loan(plan.program, plan.homes, site);
                const kind = plan.type(use.type()).value().kind();
                if (kind !== "Nominal" && kind !== "FixedArray") plan.homes.require(home);
                connect(program, plan, id, scope, children.at(children.count() - 1), home, links, true);
            }
            if ((role === "ReplaceLocal" || role === "ConditionalLocalWrite") && use.localAccess() === "Mut") {
                const home = editRow(plan.entries, id).loan(plan.program, plan.homes, use.local());
                plan.homes.require(home);
            }
            if (role === "Return" && rowCount(arrows) > 0) {
                const home = editRow(plan.entries, id).loan(plan.program, plan.homes, item(arrows, rowCount(arrows) - 1));
                if (plan.homes.at(home).indirect) connect(program, plan, id, scope, node.children().at(0), home, links, true);
            } else if (role === "Return" && signature.resultAccess() === "Mut") {
                const kind = plan.type(signature.resultType()).value().kind();
                if (kind !== "Nominal" && kind !== "FixedArray") plan.homes.require(resultSlot);
                connect(program, plan, id, scope, node.children().at(0), resultSlot, links, true);
            }
            if (role === "ExternalCall" || role === "ExternalValue") plan.provider(program, options, id, use);
            if (role === "FunctionValue") {
                const indirectId = plan.require(use.entry());
                indirect(plan, indirectId);
            }
            if (role === "ValueCall" || role === "ExternalCall" || (role === "MethodCall" && use.endpoint() === "InterfaceEndpoint")) {
                for (let i: uint32 = 0; i < use.argumentCount(); i += 1) {
                    if (use.argumentAccess(i) !== "MutArgument") continue;
                    const slot = plan.homes.create();
                    const home = plan.homes.variable(slot);
                    connect(program, plan, id, scope, use.argumentAt(i), home, links, use.argumentPlace(i) === "Payload");
                }
            } else if (role === "SourceCall" || role === "MethodCall" || role === "OperatorCall" || role === "OperatorUpdate"
                || (role === "Construct" && use.initializer() !== null)) {
                if (role === "MethodCall" && use.endpoint() !== "SourceEndpoint") {
                    plan.refuse("JS_OPERATION", concat("Unresolved method delivery ", use.endpoint()), id, site);
                    return;
                }
                const callee = plan.require(use.entry());
                if (role === "MethodCall" && use.receiverAccess() === "Mut") {
                    const receiver = use.receiver();
                    const receiverHome = item(plan.entries, callee).receiverHome;
                    if (receiver !== null) connect(program, plan, id, scope, receiver, receiverHome, links, use.receiverPlace() === "Payload");
                }
                for (let index: uint32 = 0; index < use.argumentCount(); index += 1) {
                    if (use.argumentAccess(index) === "MutArgument") {
                        const home: uint32 = item(item(plan.entries, callee).homes, index);
                        connect(program, plan, id, scope, use.argumentAt(index), home, links, use.argumentPlace(index) === "Payload");
                    }
                }
            }
            if (use.releaseKind() !== null) {
                prepare(program, plan, id, site, use.releaseStorage());
            }
        }
        const children = node.children();
        for (let i = children.count(); i > 0; i -= 1) appendRow(pending, children.at(i - 1));
    }
}

export function planLocations(program: CheckedProgram, options: NodeESM, plan: mut<Plan>): void {
    let links = createList<Connection>();
    for (let i: uint32 = 0; i < rowCount(plan.entries) && plan.diagnostic === null; i += 1) {
        discover(program, options, plan, i, links);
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
        let proc: mut<Procedure> = editRow(plan.entries, edge.caller);
        if (edge.capture !== null) {
            proc.environments.box(edge.capture);
            plan.homes.include(edge.formal, "0");
        } else {
            const actual = program.use(edge.site, proc.context);
            const selector = retain(program, proc, actual.value());
            plan.homes.include(edge.formal, selector);
        }
    }
    plan.homes.propagateSelectors();
}
