import type { TypeId } from "@types/type-rows";
import { rowAt } from "@platform/list";
import type { Program } from "@program/program";
import { is, type uint32 } from "@platform/core";
import type { Layout } from "../layout/layout.js";
import { Endless, HoldsLoan, TooLarge } from "../layout/memory.js";
import { concat } from "../platform/format.js";
import { codeLimit, codeProvider, JavaScriptDiagnostic, type SourceSite, siteOf } from "./diagnostic.js";
import { type Profile, profileWorker } from "./options.js";
import type { Reach } from "@program/reach";

function check(layout: Layout, mutex: TypeId, site: SourceSite): JavaScriptDiagnostic | null {
    const problem = layout.memory.problem(mutex);
    if (problem === null) return null;
    if (is<TooLarge>(problem)) return new JavaScriptDiagnostic(codeLimit, "Worker mutex payload exceeds the supported buffer size", site);
    if (is<Endless>(problem)) return new JavaScriptDiagnostic(codeProvider, "Worker mutex needs finite inline storage", site);
    if (is<HoldsLoan>(problem)) {
        return new JavaScriptDiagnostic(codeProvider, "Worker mutex cannot transfer a loan or an unresolved field", site);
    }
    return new JavaScriptDiagnostic(codeProvider, concat("Worker mutex has no transferable layout for ", problem.name), site);
}

// Why the output cannot use a `Mutex` of the program, or null. Its value lies in shared memory, and only a worker can wait for it.
export function checkLocks(program: Program, layout: Layout, reach: Reach, profile: Profile): JavaScriptDiagnostic | null {
    for (let position: uint32 = 0; position < reach.mutexes.count(); position += 1) {
        const site = siteOf(program, rowAt(reach.mutexOrigins, position));
        if (!profile.same(profileWorker)) {
            return new JavaScriptDiagnostic(codeProvider, "Synchronous mutex operations require the Node worker profile", site);
        }
        const problem = check(layout, reach.mutexes.at(position), site);
        if (problem !== null) return problem;
    }
    return null;
}
