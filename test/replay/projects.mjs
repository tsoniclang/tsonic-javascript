// Reconstruct each ordinary project through a single generation's public
// constructors. The caller chooses a compiler once for the whole run.
export const limits = [4096,67108864,4000000,200,512,500000000,100000,10000000,256,33554432];

function declaration(api, id, external) {
    if (!external) return null;
    const parameter = p => api.parameter(p.normalWrite,p.failureWrite,p.retained,p.callback,p.condition,p.obligation);
    const operation = op => api.operation(op.start,op.parameters.map(parameter),op.failure,op.affinity,op.reentrant,op.obligation);
    return api.contract(external.key ? api.moduleKey(...external.key) : id,
        external.revision,external.text,external.operations.map(operation));
}

export function check(api, project) {
    const roots = project.roots.map(key=>api.moduleKey(...key));
    const files = project.inputs.map(file=>{
        const id = api.moduleKey(...file.key);
        const contract = declaration(api,id,file.external);
        return api.projectSource(id,file.logical,file.path,Buffer.from(file.bytes,"base64"),contract);
    });
    const mappings = project.mappings.map(([owner,specifier,key])=>api.mapModule(owner,specifier,api.moduleKey(...key)));
    const budget = api.projectLimits(...project.limits);
    const input = project.application
        ? api.application(roots[0],files,mappings,budget,project.prelude)
        : api.library(roots,files,mappings,budget,project.prelude);
    return api.checkSource(input);
}

export function observe(api, result) {
    const kind=api.outcomeKind(result);
    const range=(size,read)=>Array.from({length:size},(_,i)=>read(i));
    if (kind==="Invalid") return {kind,issue:api.inputIssue(result),field:api.inputField(result),
        path:api.inputPath(result),owner:api.inputPackage(result),module:api.inputModule(result)};
    if (kind==="Limited") return {kind,dimension:api.limitDimension(result),used:api.limitUsed(result),
        requested:Number(api.limitRequested(result)),ceiling:api.limitCeiling(result),operation:api.limitOperation(result)};
    if (kind==="Rejected") return {kind,issues:range(api.diagnosticCount(result),i=>({
        path:api.diagnosticPath(result,i),line:api.diagnosticLine(result,i),column:api.diagnosticColumn(result,i),
        start:api.diagnosticStart(result,i),end:api.diagnosticEnd(result,i),code:api.diagnosticCode(result,i),
        spelling:api.diagnosticSpelling(result,i),production:api.diagnosticProduction(result,i),
        expected:api.diagnosticExpected(result,i),actual:api.diagnosticActual(result,i),
        related:range(api.relatedCount(result,i),j=>[api.relatedPath(result,i,j),
            api.relatedStart(result,i,j),api.relatedEnd(result,i,j)]),
    }))};
    if (kind!=="Accepted") throw Error("Unexpected compiler outcome");
    return {kind,modules:api.moduleCount(result),declarations:api.declarationCount(result),
        entries:range(api.entryCount(result),i=>[api.entryName(result,i),api.entryResult(result,i)])};
}

export function emit(api, result, project) {
    const program=api.checkedProgram(result);
    const selections=(project.names??[]).map(name=>api.compilerSelection(program,0,name));
    const bindings=(project.bindings??[]).map(row=>{
        for (let index=0;index<api.declarationCount(result);index++) {
            const site=api.externalSite(program,index);
            if (!site || site.source!==row.source || site.start!==row.start) continue;
            const e=row.evidence;
            return api.projectProvider(program,index,row.revision,row.specifier,row.symbol,e.artifact,
                e.dependencyClosure,e.importOnlyRun,e.inert,e.profile==="NodeWorker",row.convention==="Locations");
        }
        throw Error("Missing external declaration "+row.source+"@"+row.start);
    });
    const options=api.projectOptions(bindings,selections,project.worker,[]);
    const emission=api.emitJavaScript(program,options);
    if (emission.diagnostic!==null) {
        const {code,message}=emission.diagnostic;
        const site=api.diagnosticSite(emission.diagnostic);
        return {error:{code,message,site:site && [site.source,site.start]}};
    }
    return {output:emission.project,bindingSite:binding=>api.bindingSite(program,binding)};
}
