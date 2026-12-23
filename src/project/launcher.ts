import type { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { appendRow, type List } from "@platform/list";
import type { mut } from "@platform/core";
import { concat } from "../platform/format.js";
import { printModule } from "../printer/module.js";
import { runtimeLaunch, runtimePromiseOf } from "../runtime/catalog.js";
import { type RuntimeFiles, runtimeSpecifier } from "../runtime/files.js";
import { Binding } from "../tree/binding.js";
import { Invoke, Reference, type Expression } from "../tree/expression.js";
import { keywordNull } from "../tree/literal.js";
import { Import, StartItem } from "../tree/module.js";
import { Tree } from "../tree/tree.js";
import { JavaScriptFile } from "./files.js";
import type { JavaScriptExport } from "./manifest.js";

export const launcherPath = "start.mjs";
// A package can name the file as its command.
const runner = "#!/usr/bin/env node\n";
const workerPath = "worker.mjs";

// A module that imports one function and calls it. If the function gives a task, it takes the outcome as a promise, for which
// Node can wait.
function starter(specifier: string, name: string, wanted: string, waits: boolean, gives: boolean): string {
    let tree = new Tree();
    const binding: Id<Binding> = tree.bindings.add(new Binding(wanted));
    const callee = tree.expressions.add(new Reference(binding));
    const inputs = tree.expressions.run(new IdList<Expression>());
    let call: Id<Expression> = tree.expressions.add(new Invoke(callee, inputs));
    tree.items.add(new Import(specifier, name, binding));
    if (gives) {
        const bridge = tree.bindings.add(new Binding(runtimePromiseOf.name));
        tree.items.add(new Import(runtimeSpecifier(runtimePromiseOf.file), runtimePromiseOf.name, bridge));
        let taken = new IdList<Expression>();
        taken.append(call);
        taken.append(tree.expressions.add(keywordNull));
        const run = tree.expressions.run(taken);
        const target = tree.expressions.add(new Reference(bridge));
        call = tree.expressions.add(new Invoke(target, run));
    }
    tree.items.add(new StartItem(call, waits || gives));
    return printModule(tree);
}

// `main` is the export with the program. `waits` says whether it gives a task.
export function addLauncher(files: mut<List<JavaScriptFile>>, runtime: mut<RuntimeFiles>, main: JavaScriptExport, waits: boolean,
    worker: boolean): void {
    if (waits) runtime.use(runtimePromiseOf.file);
    const program = starter(concat("./", main.module), main.name, "run", false, waits);
    if (!worker) return appendRow(files, new JavaScriptFile(launcherPath, concat(runner, program)));
    runtime.use(runtimeLaunch.file);
    const launch = starter(runtimeSpecifier(runtimeLaunch.file), runtimeLaunch.name, runtimeLaunch.name, true, false);
    appendRow(files, new JavaScriptFile(launcherPath, concat(runner, launch)));
    appendRow(files, new JavaScriptFile(workerPath, program));
}
