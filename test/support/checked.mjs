import assert from "node:assert/strict";
import {
    Accepted, EvaluationLimits, ExternalModule, ExternalOperation, ExternalParameter, ModuleKey,
    ProjectLimits, ProjectRoot, SourceInput, SourceProject, checkSource,
} from "@tsonic/host";

function external(key, module) {
    const parameter = p => new ExternalParameter(p.normalWrite, p.failureWrite, p.retained,
        p.callback, p.condition, p.obligation);
    const operations = module.operations.map(op => new ExternalOperation(op.start,
        op.parameters.map(parameter), op.failure, op.affinity, op.reentrant, op.obligation));
    return new ExternalModule(key, module.revision, module.text, operations);
}

export function check(files, contracts = [], root = "main.ts") {
    const inputs = Object.entries(files).map(([file, text]) => {
        const key = new ModuleKey("project", file);
        const contract = contracts.find(m => m.source === file);
        return new SourceInput(key, file, file, Buffer.from(text), contract ? external(key, contract) : null);
    });
    const limits = new ProjectLimits(4096, 64 * 1024 * 1024, 4_000_000, 200, 512, 500_000_000,
        100_000, new EvaluationLimits(10_000_000, 256, 32 * 1024 * 1024));
    const app = ProjectRoot.application(new ModuleKey("project", root));
    const outcome = checkSource(new SourceProject(app, inputs, [], limits, true));
    assert.equal(outcome.kind(), Accepted);
    return outcome.program();
}

export function calls(program, name) {
    const nodes = program.source(program.root().module()).value().nodes();
    const result = [];
    for (let i = 0; i < nodes.count(); i += 1) {
        const node = nodes.at(i);
        const contexts = program.contexts(node).value();
        for (let j = 0; j < contexts.count(); j += 1) {
            const record = program.use(node, contexts.at(j));
            if (!record.ok() || record.value().kind() !== "SourceCall") continue;
            const entry = record.value().entry();
            if (program.entry(entry).value().name() === name) result.push({ node, entry });
        }
    }
    return result;
}
