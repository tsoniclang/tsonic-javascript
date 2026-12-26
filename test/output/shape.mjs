import ts from "typescript";

// Two descriptions of a module in one form: of the generated objects, and of the printed text as TypeScript's parser reads it.
// A binding is described by the number of its declaration, so a wrong or captured name gives a different description.
const bits = new DataView(new ArrayBuffer(8));
export function floatValue({ high, low, single }) {
    if (single) { bits.setUint32(0, low); return bits.getFloat32(0); }
    bits.setUint32(0, high);
    bits.setUint32(4, low);
    return bits.getFloat64(0);
}
export const wideValue = ({ high, low, signed }) => {
    const value = BigInt(high) << 32n | BigInt(low);
    return signed ? BigInt.asIntN(64, value) : value;
};

const number = value => {
    if (Number.isNaN(value)) return ["/", ["number", "0"], ["number", "0"]];
    if (value < 0 || Object.is(value, -0)) return negated(-value);
    if (value === Infinity) return ["/", ["number", "1"], ["number", "0"]];
    return ["number", String(value)];
};
// -Infinity is written as -1 / 0, which JavaScript reads as (-1) / 0.
const negated = value => value === Infinity ? ["/", ["prefix", "-", ["number", "1"]], ["number", "0"]] : ["prefix", "-", ["number", String(value)]];
const big = value => value < 0n ? ["prefix", "-", ["bigint", String(-value)]] : ["bigint", String(value)];

function numbering() {
    const numbers = new Map();
    return key => {
        if (!numbers.has(key)) numbers.set(key, numbers.size);
        return numbers.get(key);
    };
}

export function expected(items) {
    const number_ = numbering(), label = numbering();
    const maybe = row => row === null ? null : expression(row);
    const mark = own => own === null ? null : label(own);

    function routine(row) { return [row.star, row.parameters.map(number_), block(row.body)]; }

    function expression(row) {
        switch (row.kind) {
            case "reference": return ["name", number_(row.binding)];
            case "imul": return ["member", ["global", "Math"], "imul"];
            case "nothing": return row.empty ? ["void"] : ["null"];
            case "this": return ["this"];
            case "text": return ["text", row.value];
            case "truth": return [row.value];
            case "integer": return number(row.negative && row.magnitude !== 0 ? -row.magnitude : row.magnitude);
            case "wide": return big(wideValue(row));
            case "float": return number(floatValue(row));
            case "member": return ["member", expression(row.object), row.name];
            case "element": return row.index.kind === "text" ? ["member", expression(row.object), row.index.value]
                : ["element", expression(row.object), expression(row.index)];
            case "invoke": return ["call", expression(row.callee), row.inputs.map(expression)];
            case "create": return ["new", row.binding === null ? ["global", "Array"] : ["name", number_(row.binding)], row.inputs.map(expression)];
            case "unary": return ["prefix", row.operator, expression(row.operand)];
            case "binary": return [row.operator, expression(row.left), expression(row.right)];
            case "choice": return ["?", expression(row.test), expression(row.yes), expression(row.no)];
            case "assign": return ["=", expression(row.target), expression(row.value)];
            case "sequence": return row.items.map(expression).reduce((left, right) => [",", left, right]);
            case "array": return ["array", row.items.map(expression)];
            case "object": return ["object", row.fields.map(field => [field.name, expression(field.value)])];
            case "arrow": return ["arrow", ...routine(row)];
            case "anonymous": return ["function", ...routine(row)];
            case "yield": return ["yield", maybe(row.value)];
        }
        throw Error("Unknown expression " + row.kind);
    }

    function statement(row) {
        switch (row.kind) {
            case "evaluate": return ["evaluate", expression(row.value)];
            case "constant": return ["const", number_(row.binding), expression(row.value)];
            case "variable": return ["let", number_(row.binding), maybe(row.value)];
            case "return": return ["return", maybe(row.value)];
            case "raise": return ["throw", expression(row.value)];
            case "if": return ["if", expression(row.test), block(row.yes), row.no === null ? null : block(row.no)];
            case "do": return ["do", mark(row.label), block(row.body), expression(row.test)];
            case "repeat": {
                const forever = row.step === null && row.test?.kind === "truth" && row.test.value;
                return ["loop", mark(row.label), forever ? null : maybe(row.test), maybe(row.step), block(row.body)];
            }
            case "break": case "continue": return [row.kind, mark(row.label)];
            case "group": return ["block", mark(row.label), block(row.body)];
            case "protect": {
                const body = block(row.body);
                const binding = row.binding ? number_(row.binding) : null;
                return ["try", body, binding, row.handler && block(row.handler), row.finalizer && block(row.finalizer)];
            }
        }
        throw Error("Unknown statement " + row.kind);
    }

    function block(rows) {
        for (const row of rows) if (row.kind === "constant" || row.kind === "variable") number_(row.binding);
        return rows.map(statement);
    }

    for (const row of items) if (["function", "constant", "import"].includes(row.kind)) number_(row.binding);
    return items.map(row => {
        switch (row.kind) {
            case "function": return ["function", number_(row.binding), ...routine(row)];
            case "constant": return ["const", number_(row.binding), expression(row.value)];
            case "import": return ["import", row.specifier, row.name, number_(row.binding)];
            case "export": return ["export", number_(row.binding), row.name];
            case "reexport": return ["reexport", row.specifier, row.name, row.exported];
            case "start": return ["evaluate", expression(row.value)];
        }
        throw Error("Unknown item " + row.kind);
    });
}

export function parsed(text) {
    const file = ts.createSourceFile("printed.mjs", text, ts.ScriptTarget.ESNext, false, ts.ScriptKind.JS);
    const [problem] = file.parseDiagnostics;
    if (problem) throw Error(ts.flattenDiagnosticMessageText(problem.messageText, "\n") + " at " + text.slice(problem.start - 30, problem.start + 30));
    const S = ts.SyntaxKind;
    let count = 0, labels = 0;
    const list = nodes => Array.from(nodes);
    const spelled = node => ts.tokenToString(node);

    // Scopes hold the number of each declaration.
    const child = (outer, names) => {
        const own = new Map(names.map(name => {
            const entry = [name, count];
            count += 1;
            return entry;
        }));
        if (own.size !== names.length) throw Error("Declared twice in one scope: " + names);
        return { find: name => own.has(name) ? own.get(name) : outer?.find(name) };
    };
    const declared = statements => list(statements).flatMap(row =>
        row.kind === S.VariableStatement ? row.declarationList.declarations.map(d => d.name.text)
            : row.kind === S.FunctionDeclaration ? [row.name.text]
            : row.kind === S.ImportDeclaration ? row.importClause.namedBindings.elements.map(e => e.name.text) : []);

    function routine(node, scope) {
        const inside = child(scope, list(node.parameters).map(p => p.name.text));
        const parameters = list(node.parameters).map(p => inside.find(p.name.text));
        const body = node.body.kind === S.Block ? block(node.body, inside, new Map()) : [["return", expression(node.body, inside)]];
        return [Boolean(node.asteriskToken), parameters, body];
    }

    function expression(node, scope) {
        const sub = other => expression(other, scope);
        const maybe = other => other === undefined ? null : sub(other);
        switch (node.kind) {
            case S.ParenthesizedExpression: return sub(node.expression);
            case S.Identifier: {
                const number_ = scope.find(node.text);
                return number_ === undefined ? ["global", node.text] : ["name", number_];
            }
            case S.NullKeyword: return ["null"];
            case S.ThisKeyword: return ["this"];
            case S.TrueKeyword: return [true];
            case S.FalseKeyword: return [false];
            case S.VoidExpression: return ["void"];
            case S.StringLiteral: return ["text", node.text];
            case S.RegularExpressionLiteral: return ["pattern", node.text];
            case S.NumericLiteral: return ["number", String(Number(node.text))];
            case S.BigIntLiteral: return ["bigint", node.text.slice(0, -1)];
            case S.PropertyAccessExpression: return ["member", sub(node.expression), node.name.text];
            case S.ElementAccessExpression: return node.argumentExpression.kind === S.StringLiteral
                ? ["member", sub(node.expression), node.argumentExpression.text] : ["element", sub(node.expression), sub(node.argumentExpression)];
            case S.CallExpression: return ["call", sub(node.expression), list(node.arguments).map(sub)];
            case S.NewExpression: return ["new", sub(node.expression), list(node.arguments).map(sub)];
            case S.PrefixUnaryExpression: return ["prefix", spelled(node.operator), sub(node.operand)];
            case S.TypeOfExpression: return ["prefix", "typeof", sub(node.expression)];
            case S.ConditionalExpression: return ["?", sub(node.condition), sub(node.whenTrue), sub(node.whenFalse)];
            case S.BinaryExpression: return chain(node, scope);
            case S.ArrayLiteralExpression: return ["array", list(node.elements).map(sub)];
            case S.ObjectLiteralExpression: {
                const fields = [];
                for (const { name, initializer } of node.properties) {
                    const plain = name.kind === S.ComputedPropertyName ? null : name.text;
                    if (plain === "__proto__") throw Error("A field sets the prototype");
                    fields.push([plain ?? name.expression.text, sub(initializer)]);
                }
                return ["object", fields];
            }
            case S.ArrowFunction: return ["arrow", ...routine(node, scope)];
            case S.FunctionExpression: return ["function", ...routine(node, scope)];
            case S.AwaitExpression: return ["await", sub(node.expression)];
            case S.YieldExpression: return ["yield", maybe(node.expression)];
        }
        throw Error("Unexpected " + S[node.kind]);
    }

    function chain(node, scope) {
        const open = [];
        let first = node;
        for (; first.kind === S.BinaryExpression; first = first.left) open.push(first);
        return open.reduceRight((left, row) => [spelled(row.operatorToken.kind), left, expression(row.right, scope)], expression(first, scope));
    }

    function block(node, outer, labelled) {
        const scope = child(outer, declared(node.statements));
        return list(node.statements).map(row => statement(row, scope, labelled));
    }

    function statement(node, scope, labelled, mark = null) {
        const value = other => other === undefined ? null : expression(other, scope);
        const inner = other => other === undefined ? null : other.kind === S.Block ? block(other, scope, labelled) : [statement(other, scope, labelled)];
        switch (node.kind) {
            case S.ExpressionStatement: return ["evaluate", value(node.expression)];
            case S.VariableStatement: {
                const [{ name, initializer }] = node.declarationList.declarations;
                return [node.declarationList.flags & ts.NodeFlags.Const ? "const" : "let", scope.find(name.text), value(initializer)];
            }
            case S.ReturnStatement: return ["return", value(node.expression)];
            case S.ThrowStatement: return ["throw", value(node.expression)];
            case S.IfStatement: return ["if", value(node.expression), inner(node.thenStatement), inner(node.elseStatement)];
            case S.DoStatement: return ["do", mark, inner(node.statement), value(node.expression)];
            case S.WhileStatement: return ["loop", mark, node.expression.kind === S.TrueKeyword ? null : value(node.expression), null, inner(node.statement)];
            case S.ForOfStatement: {
                const [{ name }] = node.initializer.declarations;
                const local = child(scope, [name.text]);
                return [node.awaitModifier ? "for await" : "for of", mark, local.find(name.text), value(node.expression), block(node.statement, local, labelled)];
            }
            case S.ForStatement: return ["loop", mark, value(node.condition), value(node.incrementor), inner(node.statement)];
            case S.BreakStatement: return ["break", node.label ? labelled.get(node.label.text) : null];
            case S.ContinueStatement: return ["continue", node.label ? labelled.get(node.label.text) : null];
            case S.LabeledStatement: {
                const own = labels++;
                return statement(node.statement, scope, new Map([...labelled, [node.label.text, own]]), own);
            }
            case S.Block: return ["block", mark, block(node, scope, labelled)];
            case S.TryStatement: {
                const body = inner(node.tryBlock);
                const clause = node.catchClause;
                if (!clause) return ["try", body, null, null, inner(node.finallyBlock)];
                const name = clause.variableDeclaration?.name.text;
                const caught = name === undefined ? scope : child(scope, [name]);
                return ["try", body, name === undefined ? null : caught.find(name), block(clause.block, caught, labelled), inner(node.finallyBlock)];
            }
        }
        throw Error("Unexpected " + S[node.kind]);
    }

    const scope = child(null, declared(file.statements));
    return list(file.statements).map(row => {
        if (row.kind === S.FunctionDeclaration) return ["function", scope.find(row.name.text), ...routine(row, scope)];
        if (row.kind === S.ImportDeclaration) {
            const [link] = row.importClause.namedBindings.elements;
            return ["import", row.moduleSpecifier.text, (link.propertyName ?? link.name).text, scope.find(link.name.text)];
        }
        if (row.kind === S.ExportDeclaration) {
            const [link] = row.exportClause.elements;
            const name = (link.propertyName ?? link.name).text;
            return row.moduleSpecifier ? ["reexport", row.moduleSpecifier.text, name, link.name.text] : ["export", scope.find(name), link.name.text];
        }
        return statement(row, scope, new Map());
    });
}
