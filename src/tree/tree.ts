import { Id } from "@base/id";
import type { IdList } from "@base/id-list";
import type { mut, uint32 } from "@platform/core";
import type { Binding, Label } from "./binding.js";
import { Block } from "./block.js";
import type { Expression, FieldValue } from "./expression.js";
import type { ModuleItem } from "./module.js";
import { Rows } from "./rows.js";
import { Run } from "./run.js";
import type { Statement } from "./statement.js";

// One output module. Its items are printed in the order in which they were added.
export class Tree {
    bindings: Rows<Binding>;
    labels: Rows<Label>;
    expressions: Rows<Expression>;
    fields: Rows<FieldValue>;
    private statements: Rows<Statement>;
    items: Rows<ModuleItem>;

    constructor() {
        this.bindings = new Rows<Binding>();
        this.labels = new Rows<Label>();
        this.expressions = new Rows<Expression>();
        this.fields = new Rows<FieldValue>();
        this.statements = new Rows<Statement>();
        this.items = new Rows<ModuleItem>();
    }

    addStatement(this: mut<Tree>, statement: Statement): Id<Statement> { return this.statements.add(statement); }

    statementAt(id: Id<Statement>): Statement { return this.statements.at(id); }

    block(this: mut<Tree>, statements: IdList<Statement>): Block {
        const run = this.statements.run(statements);
        return new Block(run.first, run.count);
    }

    identity(block: Block, position: uint32): Id<Statement> {
        return this.statements.item(new Run<Statement>(block.first, block.count), position);
    }

    statement(block: Block, position: uint32): Statement { return this.statements.at(this.identity(block, position)); }
}
