import { move } from "tsonic/core";
import type { owned, uint32 } from "tsonic/core";
import { EvaluationLimits, ExternalModule, ExternalOperation, ExternalParameter, ModuleKey,
    ModuleMapping, ProjectLimits, ProjectRoot, SourceInput, SourceProject } from "@tsonic/host";
import type { ExternalAffinity, ExternalCallback, ExternalCondition, ExternalFailure, ExternalWrite,
    InputBytes, InputList, Outcome } from "@tsonic/host";

export function moduleKey(instance: string, path: string): ModuleKey {
    return new ModuleKey(instance, path);
}

export function mapModule(instance: string, specifier: string, destination: ModuleKey): ModuleMapping {
    return new ModuleMapping(instance, specifier, destination);
}

export function parameter(normal: ExternalWrite, failure: ExternalWrite, retained: boolean,
    callback: ExternalCallback, condition: ExternalCondition, obligation: string | null): ExternalParameter {
    return new ExternalParameter(normal, failure, retained, callback, condition, obligation);
}

export function operation(start: uint32, parameters: owned<InputList<ExternalParameter>>, failure: ExternalFailure,
    affinity: ExternalAffinity, reentrant: boolean, obligation: string | null): ExternalOperation {
    return new ExternalOperation(start, move(parameters), failure, affinity, reentrant, obligation);
}

export function contract(key: ModuleKey, revision: string, text: string,
    operations: owned<InputList<ExternalOperation>>): ExternalModule {
    return new ExternalModule(key, revision, text, move(operations));
}

export function source(key: ModuleKey, path: string, bytes: owned<InputBytes>,
    external: owned<ExternalModule | null>): SourceInput {
    return new SourceInput(key, path, path, move(bytes), move(external));
}

export function library(roots: owned<InputList<ModuleKey>>, inputs: owned<InputList<SourceInput>>,
    mappings: owned<InputList<ModuleMapping>>, limits: ProjectLimits, prelude: boolean): SourceProject {
    return new SourceProject(ProjectRoot.library(move(roots)), move(inputs), move(mappings), limits, prelude);
}

export function projectLimits(modules: uint32, bytes: uint32, nodes: uint32, diagnostics: uint32, depth: uint32,
    work: uint32, instances: uint32, steps: uint32, frames: uint32, allocated: uint32): ProjectLimits {
    return new ProjectLimits(modules, bytes, nodes, diagnostics, depth, work, instances, new EvaluationLimits(steps, frames, allocated));
}

export function outcomeKind(result: Outcome): string { return result.kind(); }
export function moduleCount(result: Outcome): uint32 { return result.program().modules().count(); }
export function declarationCount(result: Outcome): uint32 { return result.program().declarations().count(); }
export function entryCount(result: Outcome): uint32 { return result.program().entries().count(); }
export function inputIssue(result: Outcome): string { return result.inputIssues().at(0).code(); }
export function limitDimension(result: Outcome): string { return result.limit().dimension(); }
export function diagnosticCount(result: Outcome): uint32 { return result.diagnostics().count(); }
export function diagnosticCode(result: Outcome, index: uint32): string { return result.diagnostics().at(index).code(); }
export function diagnosticPath(result: Outcome, index: uint32): string { return result.diagnostics().at(index).diagnosticPath(); }
export function diagnosticLine(result: Outcome, index: uint32): uint32 { return result.diagnostics().at(index).line(); }
export function diagnosticColumn(result: Outcome, index: uint32): uint32 { return result.diagnostics().at(index).column(); }
