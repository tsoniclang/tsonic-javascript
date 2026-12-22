import type { CheckedUse, NodeRef } from "@tsonic/host";
import { type ParameterHome, type Plan, type Procedure } from "./plan.js";
import { item, quote } from "./text.js";

export function parameter(use: CheckedUse): number {
    const index = use.parameterPosition();
    if (index === null) throw new Error("Missing checked parameter position");
    return index;
}

export function ungroup(plan: Plan, proc: Procedure, start: NodeRef): CheckedUse {
    let use = plan.use(proc, start);
    while (use.kind() === "Group") use = plan.use(proc, proc.node(use.node()).children().at(0));
    return use;
}

class Connection {
    readonly proc: Procedure;
    readonly actual: CheckedUse;
    readonly formal: ParameterHome;
    readonly incoming: ParameterHome | null;

    constructor(proc: Procedure, actual: CheckedUse, formal: ParameterHome) {
        this.proc = proc;
        this.actual = actual;
        this.formal = formal;
        this.incoming = null;
        if (actual.kind() === "ParameterRead" || actual.kind() === "ParameterPlace") {
            const index = parameter(actual);
            if (proc.signature.parameterAccess(index) === "MutArgument") this.incoming = item(proc.homes, index);
        }
    }
}

function retain(plan: Plan, proc: Procedure, input: CheckedUse): string | null {
    const kind = input.kind();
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

function discover(plan: Plan, proc: Procedure, links: Connection[]): void {
    for (let i = 0; i < proc.homes.length; i += 1) {
        if (proc.signature.parameterAccess(i) !== "MutArgument") continue;
        const kind = plan.type(proc.signature.parameterType(i)).kind();
        const home = item(proc.homes, i);
        home.indirect = kind !== "Nominal" && kind !== "FixedArray";
    }
    const pending = [proc.entry.body()];
    while (pending.length !== 0 && plan.diagnostic === null) {
        const site = pending.pop();
        if (site === undefined) throw new Error("Missing pending site");
        const checked = plan.program.use(site, proc.entry.context());
        if (checked.ok()) {
            const use = checked.value();
            const role = use.kind();
            if (role === "Comptime" || role === "StaticRead" || role === "ConstantRead") continue;
            if (role === "ReplaceParameter" || role === "ConditionalParameterWrite" || role === "InitializeParameter") {
                const index = parameter(use);
                if (proc.signature.parameterAccess(index) === "MutArgument") item(proc.homes, index).indirect = true;
            }
            if (role === "BindLocal" && use.localAccess() !== "Value") {
                const children = proc.node(site).children();
                retain(plan, proc, ungroup(plan, proc, children.at(children.count() - 1)));
            }
            if (role === "ExternalCall" || role === "ExternalValue") plan.provider(proc, use);
            if (role === "FunctionValue") plan.require(use.entry());
            if (role === "SourceCall" || role === "MethodCall" || role === "OperatorCall" || role === "OperatorUpdate"
                || (role === "Construct" && use.initializer() !== null)) {
                if (role === "MethodCall" && use.endpoint() !== "SourceEndpoint") {
                    plan.refuse("JS_OPERATION", "Unresolved method delivery " + use.endpoint(), proc, site);
                    return;
                }
                const callee = plan.require(use.entry());
                for (let index = 0; index < use.argumentCount(); index += 1) {
                    if (use.argumentAccess(index) === "MutArgument") {
                        const actual = ungroup(plan, proc, use.argumentAt(index));
                        links.push(new Connection(proc, actual, item(callee.homes, index)));
                    }
                }
            }
            if (use.releaseKind() !== null) {
                const type = plan.type(use.releaseStorage());
                if (type.kind() === "Nominal") {
                    const drop = type.dropEntry();
                    if (drop !== null) plan.require(drop);
                }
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
    const upstream = new Map<ParameterHome, ParameterHome[]>();
    const pending: ParameterHome[] = [];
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
    for (const edge of links) {
        if (!edge.formal.indirect) continue;
        if (edge.incoming !== null) edge.formal.include(null);
        else edge.formal.include(retain(plan, edge.proc, edge.actual));
    }
}
