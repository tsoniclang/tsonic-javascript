import { appendText, createText, finishText } from "./platform/characters.js";
import { indent, join3, join4, join5, join6 } from "./text.js";

// Cooperative Node tasks. A registered consumer owns the outcome only once
// delivery starts. Closing in the intervening microtask gap still owns it.
export function taskSource(): string {
    let task = createText();
    appendText(task, "    let child = null;\n");
    appendText(task, "    let pending = null;\n");
    appendText(task, "    let consumer = null;\n");
    appendText(task, "    let closed = false;\n");
    appendText(task, "    function deliver() {\n");
    appendText(task, "        if (closed) return;\n");
    appendText(task, "        closed = true;\n");
    appendText(task, "        const outcome = pending;\n");
    appendText(task, "        const receive = consumer;\n");
    appendText(task, "        pending = null;\n");
    appendText(task, "        consumer = null;\n");
    appendText(task, "        receive(outcome);\n");
    appendText(task, "    }\n");
    appendText(task, "    function complete(ok, value) {\n");
    appendText(task, "        pending = { ok, value };\n");
    appendText(task, "        if (consumer !== null) queueMicrotask(deliver);\n");
    appendText(task, "    }\n");
    appendText(task, "    function resume(outcome) {\n");
    appendText(task, "        if (closed) return;\n");
    appendText(task, "        child = null;\n");
    appendText(task, "        let step;\n");
    appendText(task, "        try {\n");
    appendText(task, "            step = outcome === null ? frame.next()\n");
    appendText(task, "                : outcome.ok ? frame.next(outcome.value) : frame.throw(outcome.value);\n");
    appendText(task, "        } catch (error) {\n");
    appendText(task, "            complete(false, error);\n");
    appendText(task, "            return;\n");
    appendText(task, "        }\n");
    appendText(task, "        if (step.done) complete(true, step.value);\n");
    appendText(task, "        else {\n");
    appendText(task, "            child = step.value;\n");
    appendText(task, "            child.take(resume);\n");
    appendText(task, "        }\n");
    appendText(task, "    }\n");
    appendText(task, "    function take(receive) {\n");
    appendText(task, "        if (closed || consumer !== null) throw new Error(\"TaskConsumed\");\n");
    appendText(task, "        consumer = receive;\n");
    appendText(task, "        if (pending !== null) queueMicrotask(deliver);\n");
    appendText(task, "    }\n");
    appendText(task, "    function close() {\n");
    appendText(task, "        if (closed) return;\n");
    appendText(task, "        closed = true;\n");
    appendText(task, "        consumer = null;\n");
    appendText(task, "        if (pending !== null) {\n");
    appendText(task, "            const outcome = pending;\n");
    appendText(task, "            pending = null;\n");
    appendText(task, "            if (outcome.ok && release !== null) release(outcome.value);\n");
    appendText(task, "            return;\n");
    appendText(task, "        }\n");
    appendText(task, "        if (child !== null) child.close();\n");
    appendText(task, "        child = null;\n");
    appendText(task, "        const terminal = frame.return();\n");
    appendText(task, "        if (!terminal.done) throw new Error(\"SuspendingClose\");\n");
    appendText(task, "        if (terminal.value !== void 0 && release !== null) release(terminal.value);\n");
    appendText(task, "    }\n");
    appendText(task, "    resume(null);\n");
    appendText(task, "    return { take, close };");
    return finishText(task);
}

export function deferred(name: string, args: string, body: string, frame: string, start: string | null,
    release: string | null): string {
    const header = join5("function ", name, "(", args, ") {\n");
    const setup = join5("    const ", frame, " = (function* () ", indent(body), ")();\n");
    if (start === null) {
        // Prime the input guards without executing the first source statement.
        const prime = join5("    ", frame, ".next();\n    return ", frame, ";\n}");
        return join3(header, setup, prime);
    }
    const call = join6("    return ", start, "(", frame, ", ", release ?? "null");
    return join4(header, setup, call, ");\n}");
}
