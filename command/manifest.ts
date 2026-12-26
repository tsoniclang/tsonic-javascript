// The text of `manifest.json`, which tells a caller in JavaScript what the output has.
import { List, rowAt, rowCount } from "@platform/list";
import { JavaScriptProject } from "../src/project/emission";
import { JavaScriptBinding, JavaScriptExport } from "../src/project/manifest";

const digits: string[16] = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "a", "b", "c", "d", "e", "f"];

// A text of JSON.
export function quoted(text: string): string {
    let parts: string[] = [];
    for (const code of text) {
        if (code === "\"".code) parts.add("\\\"");
        else if (code === "\\".code) parts.add("\\\\");
        else if (code >= 32) parts.add(string.fromCode(code) ?? "");
        else parts.add(`\\u00${code >= 16 ? "1" : "0"}${digits[code % 16]}`);
    }
    return `"${parts.join("")}"`;
}

function texts(rows: List<string>): string {
    let parts: string[] = [];
    for (let position: uint32 = 0; position < rowCount(rows); position += 1) parts.add(quoted(rowAt(rows, position)));
    return `[${parts.join(", ")}]`;
}

function listed(rows: Slice<string>): string { return rows.count === 0 ? "[]" : `[\n    ${rows.join(",\n    ")}\n  ]`; }

export function manifestText(project: JavaScriptProject): string {
    let exports: string[] = [];
    for (let position: uint32 = 0; position < rowCount(project.exports); position += 1) {
        const row: borrow<JavaScriptExport> = rowAt(project.exports, position);
        exports.add(`{ "module": ${quoted(row.module)}, "name": ${quoted(row.name)}, "parameters": ${texts(row.parameters)}, "result": ${quoted(row.result)} }`);
    }
    let bindings: string[] = [];
    for (let position: uint32 = 0; position < rowCount(project.bindings); position += 1) {
        const row: borrow<JavaScriptBinding> = rowAt(project.bindings, position);
        bindings.add(`{ "id": ${quoted(row.id)}, "name": ${quoted(row.name)}, "specifier": ${quoted(row.specifier)} }`);
    }
    const launcher = project.launcher;
    const start = launcher === null ? "null" : quoted(launcher);
    return `{
  "profile": ${quoted(project.profile)},
  "launcher": ${start},
  "exports": ${listed(exports)},
  "bindings": ${listed(bindings)}
}
`;
}
