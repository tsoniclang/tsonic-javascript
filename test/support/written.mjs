// For the generic functions of a source: programs that call one with chosen types, and the same programs with these types
// written into the body.
import ts from "typescript";

const failing = `
class HeldTasks { items: Task<void>[]; constructor(items: owned<Task<void>[]>) { this.items = move(items); } }
async function nothingAtAll(): Task<void> { }
async function failingTask(): Task<void> { try { await nothingAtAll(); } finally { throw new Error("released"); } }
`;
const integers = new Set(["int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64", "nint", "nuint", "float32", "float64"]);
const scalars = new Set([...integers, "boolean", "string"]);
const capabilities = new Set(["Movable", "Copyable", "ImplicitlyCopyable", "Sendable", "Shareable"]);
const wrappers = new Set(["owned", "mut", "borrow"]);

const parse = text => ts.createSourceFile("entry.ts", text, ts.ScriptTarget.Latest, true);
const typeOf = text => parse(`type X = ${text};`).statements[0].type;
const nameOf = node => ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) ? node.typeName.text : null;

// An expression with a value of the type, or null. `aliases` has the type aliases of the source.
function value(node, aliases, seed, depth = 0) {
    if (depth > 6) return null;
    const inner = next => value(next, aliases, seed, depth + 1);
    if (ts.isParenthesizedTypeNode(node)) return inner(node.type);
    if (node.kind === ts.SyntaxKind.BooleanKeyword) return seed % 2 === 0 ? "true" : "false";
    if (node.kind === ts.SyntaxKind.StringKeyword) return JSON.stringify("ab".repeat(seed + 1));
    if (ts.isLiteralTypeNode(node)) return node.getText();
    if (ts.isArrayTypeNode(node)) {
        const items = [0, 1].map(next => value(node.elementType, aliases, seed + next, depth + 1));
        return items.includes(null) ? null : `[${items.join(", ")}]`;
    }
    if (ts.isTypeLiteralNode(node)) {
        const fields = node.members.map(member => ts.isPropertySignature(member) && member.type ? [member.name.getText(), inner(member.type)] : [null, null]);
        return fields.some(([, given]) => given === null) ? null : `{ ${fields.map(row => row.join(": ")).join(", ")} }`;
    }
    if (ts.isUnionTypeNode(node)) return inner(node.types[seed % node.types.length]);
    const name = nameOf(node);
    if (name === null) return null;
    if (integers.has(name)) return String(seed + 1);
    if (name === "Task") return "failingTask()";
    if (name === "Shared") return "new Shared<HeldTasks>(new HeldTasks([failingTask()]))";
    const alias = aliases.get(name);
    return alias === undefined || node.typeArguments ? null : inner(alias);
}

// The text of a node with each name of `types` replaced.
function written(node, types) {
    const source = node.getSourceFile(), changes = [];
    const visit = next => {
        const name = nameOf(next);
        if (name !== null && types.has(name)) changes.push([next.getStart(), next.end, types.get(name)]);
        else if (ts.isIdentifier(next) && types.has(next.text) && !ts.isPropertyAccessExpression(next.parent)) changes.push([next.getStart(), next.end, types.get(next.text)]);
        else ts.forEachChild(next, visit);
    };
    visit(node);
    let text = "", from = node.getStart();
    for (const [start, end, to] of changes) {
        text += source.text.slice(from, start) + to;
        from = end;
    }
    return text + source.text.slice(from, node.end);
}

// The shapes that the body asks for, so that some answers are known and some are not.
function asked(body, names) {
    const shapes = new Set();
    const visit = node => {
        if (ts.isCallExpression(node) && ["has", "is"].includes(node.expression.getText())) {
            for (const type of node.typeArguments ?? []) if (!names.some(name => new RegExp(`\\b${name}\\b`).test(type.getText()))) shapes.add(type.getText());
        }
        ts.forEachChild(node, visit);
    };
    visit(body);
    return [...shapes].slice(0, 3);
}

// Lists of types for the type parameters, or none if a bound asks for more than a capability.
function choices(declaration) {
    const names = declaration.typeParameters.map(row => row.name.text), bounds = declaration.typeParameters.map(row => row.constraint?.getText() ?? "");
    const fixed = bounds.map(bound => /^comptime<(\w+)>$/.exec(bound)?.[1]);
    if (bounds.some((bound, i) => fixed[i] ? !scalars.has(fixed[i]) || fixed[i] === "string" : bound !== "" && !bound.split("&").every(row => capabilities.has(row.trim())))) return [];
    const throwing = bound => bound === "" ? "Task<void>" : /Implicitly|Send|Share/.test(bound) ? null : "Shared<HeldTasks>";
    const shapes = asked(declaration.body, names), plain = ["int32", ...shapes, ...shapes.map(shape => `${shape} | { other: int32 }`)];
    const constant = (kind, seed) => kind === "boolean" ? String(seed % 2 === 0) : String(seed + 1);
    const lists = plain.map((type, seed) => bounds.map((_, i) => fixed[i] ? constant(fixed[i], seed) : type));
    for (const type of plain) for (let at = 0; at < names.length; at += 1) {
        if (!fixed[at] && throwing(bounds[at]) !== null) lists.push(bounds.map((_, i) => i === at ? throwing(bounds[i]) : fixed[i] ? constant(fixed[i], 1) : type));
    }
    return [...new Map(lists.map(list => [list.join(), list])).values()];
}

// The function that calls, or null if an input has no simple value.
function caller(declaration, types, aliases, callee) {
    const lines = [], inputs = [];
    for (const [i, parameter] of declaration.parameters.entries()) {
        if (parameter.initializer || parameter.questionToken || parameter.dotDotDotToken || !parameter.type) return null;
        let type = typeOf(written(parameter.type, types)), wrapper = nameOf(type);
        if (wrappers.has(wrapper)) type = type.typeArguments[0];
        else wrapper = null;
        const given = value(type, aliases, i);
        if (given === null) return null;
        lines.push(`let given${i}: ${type.getText()} = ${given};`);
        inputs.push(wrapper === "owned" ? `move(given${i})` : `given${i}`);
    }
    const result = declaration.type === undefined ? null : typeOf(written(declaration.type, types)), name = result === null ? null : nameOf(result);
    if (result === null) return null;
    const call = `${callee}(${inputs.join(", ")})`, text = result.getText();
    if (name === "Sequence") return `export function run(): int32 { ${lines.join(" ")} let n: int32 = 0; for (const item of ${call}) n += 1; return n; }`;
    if (name === "Task") {
        const inside = result.typeArguments[0].getText();
        return scalars.has(inside) ? `export async function run(): Task<${inside}> { ${lines.join(" ")} return await ${call}; }`
            : inside === "void" ? `export async function run(): Task<int32> { ${lines.join(" ")} await ${call}; return 1; }` : null;
    }
    if (scalars.has(text)) return `export function run(): ${text} { ${lines.join(" ")} return ${call}; }`;
    if (text === "void") return `export function run(): int32 { ${lines.join(" ")} ${call}; return 1; }`;
    return `export function run(): int32 { ${lines.join(" ")} const result = ${call}; return 1; }`;
}

// For each choice `{ name, generic, written }`: two texts that export the function `run`.
export function* pairs(text) {
    if (/\brun\b/.test(text)) text = text.replace(/\brun\b/g, "runs");
    const source = parse(text), aliases = new Map();
    for (const row of source.statements) if (ts.isTypeAliasDeclaration(row) && !row.typeParameters) aliases.set(row.name.text, row.type);
    for (const row of source.statements) {
        if (!ts.isFunctionDeclaration(row) || !row.typeParameters || !row.body || !row.name) continue;
        for (const list of choices(row)) {
            const types = new Map(row.typeParameters.map((parameter, i) => [parameter.name.text, /[|&]/.test(list[i]) ? `(${list[i]})` : list[i]]));
            const name = row.name.text, copy = `${name}Written`;
            const [first, second] = [caller(row, types, aliases, `${name}<${list.join(", ")}>`), caller(row, types, aliases, copy)];
            if (first === null) continue;
            const kind = `${row.modifiers?.some(next => next.kind === ts.SyntaxKind.AsyncKeyword) ? "async " : ""}function${row.asteriskToken ? "*" : ""}`;
            const inputs = row.parameters.map(parameter => written(parameter, types)).join(", ");
            const body = `${kind} ${copy}(${inputs}): ${written(row.type, types)} ${written(row.body, types)}`;
            yield { name: `${name}<${list.join(", ")}>`, generic: `${text}\n${failing}\n${first}`, written: `${text}\n${failing}\n${body}\n${second}` };
        }
    }
}
