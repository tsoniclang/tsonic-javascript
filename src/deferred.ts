import type { Plan, Procedure } from "./plan.js";

// Cooperative Node tasks. A registered consumer owns the outcome only once
// delivery starts. Closing in the intervening microtask gap still owns it.
const task = `    let child = null;
    let pending = null;
    let consumer = null;
    let closed = false;
    function deliver() {
        if (closed) return;
        closed = true;
        const outcome = pending;
        const receive = consumer;
        pending = null;
        consumer = null;
        receive(outcome);
    }
    function complete(ok, value) {
        pending = { ok, value };
        if (consumer !== null) queueMicrotask(deliver);
    }
    function resume(outcome) {
        if (closed) return;
        child = null;
        let step;
        try {
            step = outcome === null ? frame.next()
                : outcome.ok ? frame.next(outcome.value) : frame.throw(outcome.value);
        } catch (error) {
            complete(false, error);
            return;
        }
        if (step.done) complete(true, step.value);
        else {
            child = step.value;
            child.take(resume);
        }
    }
    function take(receive) {
        if (closed || consumer !== null) throw new Error("TaskConsumed");
        consumer = receive;
        if (pending !== null) queueMicrotask(deliver);
    }
    function close() {
        if (closed) return;
        closed = true;
        consumer = null;
        if (pending !== null) {
            const outcome = pending;
            pending = null;
            if (outcome.ok && release !== null) release(outcome.value);
            return;
        }
        if (child !== null) child.close();
        child = null;
        const terminal = frame.return();
        if (!terminal.done) throw new Error("SuspendingClose");
        if (terminal.value !== void 0 && release !== null) release(terminal.value);
    }
    resume(null);
    return { take, close };`;

export function deferred(plan: Plan, proc: Procedure, args: string[], body: string): string {
    const sequence = proc.declaration.functionKind() === "Generator";
    const frame = plan.prefix + "frame";
    const header = "function " + proc.name + "(" + args.join(", ") + ") {";
    const lines = [header, "    const " + frame + " = (function* () " + body.replaceAll("\n", "\n    ") + ")();"];
    if (sequence) {
        // Prime the input guards without executing the first source statement.
        lines.push("    " + frame + ".next();", "    return " + frame + ";");
    } else {
        const result = plan.type(proc.signature.resultType()).typeArgument(0);
        const release = proc.module.releases.symbol(plan, proc, proc.entry.functionNode(), result);
        const start = proc.module.helpers.define("startTask", "frame, release", task);
        lines.push("    return " + start + "(" + frame + ", " + (release ?? "null") + ");");
    }
    lines.push("}");
    return lines.join("\n");
}
