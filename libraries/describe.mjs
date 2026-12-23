import { createHash } from "node:crypto";
import ts from "typescript";
import { find } from "./find.mjs";
import { Forms } from "./forms.mjs";
import { open } from "./program.mjs";
import { calls } from "./signatures.mjs";

const S = ts.SymbolFlags;
const id = (...names) => createHash("sha256").update(JSON.stringify(names)).digest("hex").slice(0, 32);
const line = call => "(" + call.inputs.map(item => item.name + ": " + item.text).join(", ") + "): " + call.result.text;

// Describes the exports in `uses`, a list of { library, names }, and the members with a name in `members`.
export function describe(folder, uses, members) {
    const program = open(folder, uses.map(row => row.library)), { checker } = program, spelled = new Set(members);
    return uses.map(({ library, names }) => {
        const exported = program.exportsOf(library), rows = { declarations: [], facts: [], links: [], omitted: [] };
        const wanted = new Map(), queue = [];
        const forms = new Forms(checker);
        // Only the types of forms that are kept are described.
        function need(type) {
            if (type === null || wanted.has(type.symbol)) return;
            wanted.set(type.symbol, type.symbol.name);
            queue.push([type.symbol, type]);
        }
        const native = [library.package, library.version, library.native];

        function form(owner, name, call, kind, prefix) {
            for (const item of [...call.inputs, call.result]) need(item.handle);
            const own = id(...native, owner, name, kind, call.signature, call.inputs.map(item => item.text));
            rows.links.push({ id: own, module: library.native, owner, name, kind, signature: call.signature, inputs: call.inputs.map(item => item.convert), result: call.result.convert });
            for (const [index, item] of call.inputs.entries()) {
                if (item.values !== null) rows.facts.push({ id: own, subject: { input: index }, fact: { values: item.values } });
            }
            return { id: own, native: owner === null ? name : owner + "." + name, text: prefix + line(call) + ";" };
        }
        function several(owner, name, type, at, kind, prefix) {
            const answer = calls(forms, checker, type.getCallSignatures(), at);
            for (const item of answer.omitted) rows.omitted.push({ owner, name, ...item });
            return answer.calls.map(call => form(owner, name, call, kind, prefix));
        }
        function one(name) {
            let symbol = exported.get(name);
            if (symbol === undefined) { rows.omitted.push({ owner: null, name, inputs: null, reason: "absent" }); return; }
            if (symbol.flags & S.Alias) symbol = checker.getAliasedSymbol(symbol);
            const at = symbol.valueDeclaration ?? symbol.declarations[0];
            if (symbol.flags & (S.Class | S.Interface)) { need(checker.getDeclaredTypeOfSymbol(symbol)); return; }
            const type = checker.getTypeOfSymbolAtLocation(symbol, at);
            if (type.getCallSignatures().length === 0) { rows.omitted.push({ owner: null, name, inputs: null, reason: "a value that is not a function" }); return; }
            rows.declarations.push(...several(null, name, type, at, "function", "export declare function " + name));
        }
        function data(symbol, type) {
            const name = wanted.get(symbol), own = id(...native, name, "class"), fields = [];
            for (const row of forms.fields(type)) {
                if (row.optional && !spelled.has(row.name)) continue;
                if (row.text === null) { rows.omitted.push({ owner: name, name: row.name, inputs: 0, reason: "it is " + row.reason }); continue; }
                if (row.values !== null) rows.facts.push({ id: own, subject: { field: row.name }, fact: { values: row.values } });
                fields.push(row);
            }
            const needed = fields.filter(row => !row.optional).map(row => row.name + ": " + row.text).join(", ");
            rows.facts.push({ id: own, subject: "whole", fact: { category: "value" } });
            rows.links.push({ id: own, module: library.native, owner: name, name: null, kind: "data", fields: fields.map(row => ({ name: row.name, optional: row.optional })) });
            rows.declarations.push({ id: own, native: name, members: [],
                text: "export declare class " + name + " implements ImplicitlyCopyable {\n"
                    + fields.map(row => "    " + row.name + ": " + row.text + ";\n").join("") + "    constructor(" + needed + ");\n}" });
        }
        function handle(symbol, type) {
            const name = wanted.get(symbol), own = id(...native, name, "class"), body = [];
            for (const member of checker.getPropertiesOfType(type)) {
                if (!spelled.has(member.name)) continue;
                const at = member.valueDeclaration ?? member.declarations?.[0];
                if (at === undefined || ts.getCombinedModifierFlags(at) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) continue;
                const shape = checker.getTypeOfSymbolAtLocation(member, at);
                if (shape.getCallSignatures().length > 0) { body.push(...several(name, member.name, shape, at, "method", member.name)); continue; }
                const read = forms.result(shape);
                if (read.text === null) { rows.omitted.push({ owner: name, name: member.name, inputs: 0, reason: "it is " + read.reason }); continue; }
                body.push(form(name, member.name, { signature: 0, inputs: [], result: read }, "read", member.name));
            }
            rows.facts.push({ id: own, subject: "whole", fact: { category: "handle" } }, { id: own, subject: "whole", fact: { contains: [] } });
            rows.declarations.push({ id: own, native: name, members: body,
                text: "export declare class " + name + " implements ImplicitlyCopyable {\n    private constructor();\n"
                    + body.map(row => "    " + row.text + "\n").join("") + "}" });
        }
        for (const name of names) one(name);
        while (queue.length > 0) {
            const [symbol, type] = queue.shift();
            if (forms.isData(type)) data(symbol, type); else handle(symbol, type);
        }
        return { identity: library, ...rows };
    });
}

export { find };
