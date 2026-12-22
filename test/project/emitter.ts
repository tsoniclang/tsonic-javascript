import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import type { BodyRows } from "@core/body";
import { Call } from "@core/call";
import type { ExternalKey, InstanceId, InstanceKey, ModuleConstantId, ModuleConstantKey } from "@core/key";
import type { OperationRow } from "@core/operation";
import type { Slot } from "@core/slot";
import { rowAt, rowCount } from "@platform/list";
import type { Program } from "@program/program";
import type { ModuleId } from "@source/project";
import { type borrow, is, move, type mut, type uint32 } from "tsonic/core";
import type { Layout } from "../../src/layout/layout.js";
import { Marks } from "../../src/layout/graph.js";
import { codeLimit, JavaScriptDiagnostic } from "../../src/project/diagnostic.js";
import type { RuntimeFiles } from "../../src/project/files.js";
import type { ImportLink, Links } from "../../src/project/links.js";
import { runtimeLock } from "../../src/runtime/catalog.js";
import { Binding } from "../../src/tree/binding.js";
import { type Expression, Invoke, Reference } from "../../src/tree/expression.js";
import { TextLiteral } from "../../src/tree/literal.js";
import { ConstantItem, Export, FunctionItem, Import, Reexport } from "../../src/tree/module.js";
import { plainRoutine, Routine } from "../../src/tree/routine.js";
import { Evaluate, type Statement } from "../../src/tree/statement.js";
import { Tree } from "../../src/tree/tree.js";

// Takes the place of `emit`. Of a body it keeps only the direct calls, without inputs, and the constants of other modules.
class Emitter {
    tree: Tree;
    // By function of the program: its binding in this module plus one.
    functions: Marks;

    constructor(program: Program) {
        this.tree = new Tree();
        this.functions = new Marks(program.rows.instances.count());
    }

    imported(this: mut<Emitter>, link: ImportLink): Id<Binding> {
        const binding = this.tree.bindings.add(new Binding(link.name));
        this.tree.items.add(new Import(link.specifier, link.name, binding));
        return binding;
    }

    called(this: mut<Emitter>, links: Links, from: ModuleId, target: InstanceId): Id<Binding> {
        const link = links.instance(from, target);
        if (link !== null) return this.imported(link);
        return new Id<Binding>(this.functions.at(target.position) - 1);
    }
}

function body(emitter: mut<Emitter>, links: Links, from: ModuleId, rows: BodyRows): Routine {
    let statements = new IdList<Statement>();
    for (let position: uint32 = 0; position < rows.operations.count(); position += 1) {
        const operation = rows.operations.at(new Id<OperationRow>(position)).operation;
        if (!is<Call>(operation)) continue;
        const target = operation.target;
        let binding: Id<Binding> | null = null;
        if (is<Id<InstanceKey>>(target)) binding = emitter.called(links, from, target);
        else if (is<Id<ExternalKey>>(target)) binding = emitter.imported(links.external(target));
        if (binding === null) continue;
        const callee = emitter.tree.expressions.add(new Reference(binding));
        const inputs = emitter.tree.expressions.run(new IdList<Expression>());
        const call = emitter.tree.expressions.add(new Invoke(callee, inputs));
        statements.append(emitter.tree.addStatement(new Evaluate(call)));
    }
    const parameters = emitter.tree.bindings.run(new IdList<Binding>());
    const block = emitter.tree.block(statements);
    return new Routine(parameters, block);
}

export function emitCalls(program: Program, layout: Layout, links: Links, file: uint32,
    runtime: mut<RuntimeFiles>): Tree | JavaScriptDiagnostic {
    let emitter = new Emitter(program);
    const module = links.modules.at(file);
    for (let position: uint32 = 0; position < module.functions.count(); position += 1) {
        const id = module.functions.at(position);
        const name = program.rows.instances.at(id).name;
        if (name === "deep") return new JavaScriptDiagnostic(codeLimit, "Too deep", null);
        if (name === "lock") runtime.use(runtimeLock.file);
        const binding = emitter.tree.bindings.add(new Binding(name));
        emitter.functions.set(id.position, binding.position + 1);
    }
    let constants = new Marks(program.rows.moduleConstants.count());
    for (let position: uint32 = 0; position < module.constants.count(); position += 1) {
        const id = module.constants.at(position);
        const binding = emitter.tree.bindings.add(new Binding(program.rows.moduleConstants.at(id).name));
        const value = emitter.tree.expressions.add(new TextLiteral("constant"));
        emitter.tree.items.add(new ConstantItem(binding, value));
        constants.set(id.position, binding.position + 1);
    }
    for (let position: uint32 = 0; position < module.functions.count(); position += 1) {
        const id = module.functions.at(position);
        const routine = body(emitter, links, module.module, program.rows.instances.at(id).code.body.rows);
        const binding = new Id<Binding>(emitter.functions.at(id.position) - 1);
        emitter.tree.items.add(new FunctionItem(binding, plainRoutine, routine));
    }
    const exports = links.exports(file);
    for (let position: uint32 = 0; position < rowCount(exports); position += 1) {
        const row = rowAt(exports, position);
        const target = row.target;
        if (is<Id<ModuleConstantKey>>(target)) {
            emitter.tree.items.add(new Export(new Id<Binding>(constants.at(target.position) - 1), row.name));
            continue;
        }
        const link = links.instance(module.module, target);
        if (link !== null) emitter.tree.items.add(new Reexport(link.specifier, link.name, row.name));
        else emitter.tree.items.add(new Export(new Id<Binding>(emitter.functions.at(target.position) - 1), row.name));
    }
    const empty = new Tree();
    const tree = move(emitter.tree);
    emitter.tree = move(empty);
    return move(tree);
}
