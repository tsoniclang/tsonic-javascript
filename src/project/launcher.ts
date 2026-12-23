import type { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { appendRow, type List } from "@platform/list";
import type { mut } from "@platform/core";
import { concat } from "../platform/format.js";
import { printModule } from "../printer/module.js";
import { runtimeLaunch } from "../runtime/catalog.js";
import { type RuntimeFiles, runtimeSpecifier } from "../runtime/files.js";
import { Binding } from "../tree/binding.js";
import { Invoke, Reference, type Expression } from "../tree/expression.js";
import { Import, StartItem } from "../tree/module.js";
import { Tree } from "../tree/tree.js";
import { JavaScriptFile } from "./files.js";

export const launcherPath = "start.mjs";
const workerPath = "worker.mjs";

// A module that imports one function and calls it.
function starter(specifier: string, name: string, wanted: string, waits: boolean): string {
    let tree = new Tree();
    const binding: Id<Binding> = tree.bindings.add(new Binding(wanted));
    const callee = tree.expressions.add(new Reference(binding));
    const inputs = tree.expressions.run(new IdList<Expression>());
    const call = tree.expressions.add(new Invoke(callee, inputs));
    tree.items.add(new Import(specifier, name, binding));
    tree.items.add(new StartItem(call, waits));
    return printModule(tree);
}

// `entry` is the output file of the root and `name` the name under which it exports the program.
export function addLauncher(files: mut<List<JavaScriptFile>>, runtime: mut<RuntimeFiles>, entry: string, name: string,
    worker: boolean): void {
    const program = starter(concat("./", entry), name, "run", false);
    if (!worker) return appendRow(files, new JavaScriptFile(launcherPath, program));
    runtime.use(runtimeLaunch.file);
    const launch = starter(runtimeSpecifier(runtimeLaunch.file), runtimeLaunch.name, runtimeLaunch.name, true);
    appendRow(files, new JavaScriptFile(launcherPath, launch));
    appendRow(files, new JavaScriptFile(workerPath, program));
}
