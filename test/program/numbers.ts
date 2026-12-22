import { Id } from "@base/id";
import { IdList } from "@base/id-list";
import { Convert } from "@core/compute";
import type { Place } from "@core/place";
import type { Slot } from "@core/slot";
import { createList } from "@platform/list";
import type { Program } from "@program/program";
import { modeChecked, modeWrapping, NumericOperation } from "@types/operators";
import { move, type mut, type uint32 } from "tsonic/core";
import { reference } from "../../src/emit/expression.js";
import { FaultSite, Frame } from "../../src/emit/frame.js";
import { Link } from "../../src/emit/link.js";
import { arithmetic, convert, single } from "../../src/emit/number.js";
import type { ExternalBinding } from "../../src/project/bindings.js";
import type { Links } from "../../src/project/links.js";
import { printModule } from "../../src/printer/module.js";
import { Binding } from "../../src/tree/binding.js";
import { Export, FunctionItem } from "../../src/tree/module.js";
import { plainRoutine, Routine } from "../../src/tree/routine.js";
import { Return } from "../../src/tree/statement.js";
import { createBuilder, createDraft, domain, instance, nothing, operator, program } from "./client.js";
import { connect } from "./links.js";

// A program without content. The functions of the test are added to its module.
class App {
    readonly program: Program;
    readonly links: Links;

    constructor() {
        let builder = createBuilder();
        const type = nothing(builder);
        instance(builder, createDraft(), "main", 0, type, 2);
        this.program = program(move(builder));
        this.links = connect(this.program, createList<ExternalBinding>());
    }
}

export function createApp(): App { return new App(); }
export function createModule(app: App): Link { return new Link(app.program, app.links, 0); }

function publish(link: mut<Link>, name: string, body: Routine): void {
    const binding = link.tree.bindings.add(new Binding(name));
    link.item(new FunctionItem(binding, plainRoutine, body));
    link.item(new Export(binding, name));
}

// Adds a function of one or two inputs. For a conversion, `operation` is empty and `to` is the target.
export function add(link: mut<Link>, name: string, operation: string, from: string, to: string, checked: boolean): void {
    const left = link.tree.bindings.add(new Binding("a"));
    const right = link.tree.bindings.add(new Binding("b"));
    let inputs = new IdList<Binding>();
    inputs.append(left);
    inputs.append(right);
    const parameters = link.tree.bindings.run(inputs);
    let frame = new Frame(link, 0);
    frame.settle(left);
    frame.settle(right);
    const first = reference(frame.link.tree, left);
    const second = reference(frame.link.tree, right);
    const site = new FaultSite(operation === "" ? "Convert" : operation, 3, 7);
    const policy = checked ? modeChecked : modeWrapping;
    if (operation === "") {
        const row = new Convert(new Id<Slot>(0), domain(from), domain(to), policy, new Id<Place>(0));
        const value = convert(frame, row, first, site);
        frame.statement(new Return(value));
    } else {
        const row = new NumericOperation(operator(operation), domain(from), policy);
        const one = operation === "Negate" || operation === "Complement";
        const value = one ? single(frame, row, first, site) : arithmetic(frame, row, first, second, site);
        frame.statement(new Return(value));
    }
    const body = frame.finish();
    publish(link, name, new Routine(parameters, body));
}

export function print(link: mut<Link>): string {
    link.finish();
    return printModule(link.tree);
}
