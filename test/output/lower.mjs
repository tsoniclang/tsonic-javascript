// Turns the plain objects of generate.mjs into a Tree of the compiler and prints it. The answer has the text and the mappings.
// An expression or a statement can have its place in the source as `mark: [line, column]`.
export function printed(api, items) {
    const b = api.createBuilder();
    const bindings = new Map(), labels = new Map(), tails = new Map();
    const once = (map, key, make) => {
        if (!map.has(key)) map.set(key, make());
        return map.get(key);
    };
    const name = binding => once(bindings, binding, () => api.nameBinding(b, binding.wanted));
    const label = own => own === null ? null : once(labels, own, () => api.newLabel(b));
    const maybe = row => row === null ? null : expression(row);
    const values = rows => { for (const id of rows.map(expression)) api.gatherValue(b, id); };

    function routine(row) {
        const body = block(row.body);
        for (const binding of row.parameters) api.gatherParameter(b, name(binding));
        return body;
    }

    // Rows inside of others have marks of their own, so the one of this row counts again after them.
    let current = 0;
    function within(row, add) {
        const before = current;
        current = row.mark === undefined ? 0 : api.mark(b, ...row.mark);
        api.from(b, current);
        const id = add(row);
        current = before;
        api.from(b, current);
        return id;
    }
    const expression = row => within(row, addExpression), statement = row => within(row, addStatement);

    function addExpression(row) {
        switch (row.kind) {
            case "reference": return api.reference(b, name(row.binding));
            case "imul": return api.imul(b);
            case "nothing": return api.nothing(b, row.empty);
            case "this": return api.self(b);
            case "text": return api.text(b, row.value);
            case "truth": return api.truth(b, row.value);
            case "integer": return api.integer(b, row.negative, row.magnitude);
            case "wide": return api.wide(b, row.high, row.low, row.signed);
            case "float": return api.float(b, row.high, row.low, row.single);
            case "member": return api.member(b, expression(row.object), row.name);
            case "element": return api.element(b, expression(row.object), expression(row.index));
            case "unary": return api.unary(b, row.operator, expression(row.operand));
            case "binary": return api.binary(b, row.operator, expression(row.left), expression(row.right));
            case "choice": return api.choice(b, expression(row.test), expression(row.yes), expression(row.no));
            case "assign": return api.assign(b, expression(row.target), expression(row.value));
            case "yield": return api.suspend(b, maybe(row.value));
            case "invoke": { const callee = expression(row.callee); values(row.inputs); return api.invoke(b, callee); }
            case "create": values(row.inputs); return row.binding === null ? api.createArray(b) : api.create(b, name(row.binding));
            case "sequence": values(row.items); return api.sequence(b);
            case "array": values(row.items); return api.array(b);
            case "object": {
                const ids = row.fields.map(field => expression(field.value));
                row.fields.forEach((field, index) => api.gatherField(b, field.name, ids[index]));
                return api.object(b);
            }
            case "arrow": return api.arrow(b, routine(row));
            case "anonymous": { const body = routine(row); return api.anonymous(b, row.star, body); }
            default: throw Error("Unknown expression " + row.kind);
        }
    }

    function addStatement(row) {
        switch (row.kind) {
            case "evaluate": return api.evaluate(b, expression(row.value));
            case "constant": return api.constant(b, name(row.binding), expression(row.value));
            case "variable": return api.variable(b, name(row.binding), maybe(row.value));
            case "return": return api.giveBack(b, maybe(row.value));
            case "raise": return api.raise(b, expression(row.value));
            case "if": return api.branch(b, expression(row.test), block(row.yes), row.no === null ? null : block(row.no));
            case "do": return api.doWhile(b, label(row.label), block(row.body), expression(row.test));
            case "repeat": return api.repeat(b, label(row.label), maybe(row.test), maybe(row.step), block(row.body));
            case "break": return api.leave(b, label(row.label));
            case "continue": return api.proceed(b, label(row.label));
            case "group": return api.group(b, label(row.label), block(row.body));
            case "tail": return once(tails, row, () => { const first = statement(row.statement); return api.tail(b, first, statement(row.rest)); });
            case "protect":
                if (row.handler === null) return api.finalized(b, block(row.body), block(row.finalizer));
                return api.caught(b, block(row.body), row.binding === null ? null : name(row.binding), block(row.handler),
                    row.finalizer === null ? null : block(row.finalizer));
            default: throw Error("Unknown statement " + row.kind);
        }
    }

    function block(rows) {
        for (const id of rows.map(statement)) api.gatherStatement(b, id);
        return api.takeBlock(b);
    }

    for (const row of items) switch (row.kind) {
        case "function": { const body = routine(row); api.functionItem(b, name(row.binding), row.star, body); break; }
        case "constant": api.constantItem(b, name(row.binding), expression(row.value)); break;
        case "import": api.importItem(b, row.specifier, row.name, name(row.binding)); break;
        case "export": api.exportItem(b, name(row.binding), row.name); break;
        case "reexport": api.reexportItem(b, row.specifier, row.name, row.exported); break;
        case "start": api.startItem(b, expression(row.value)); break;
        default: throw Error("Unknown item " + row.kind);
    }
    return api.print(b);
}

export function print(api, items) { return printed(api, items).text; }
