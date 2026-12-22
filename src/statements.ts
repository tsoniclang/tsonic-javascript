import type { mut, uint32 } from "./platform/core.js";
import { unitLength } from "./platform/characters.js";
import { symbol } from "./release.js";
import { item, appendRow, createList, editRow, popRow, rowCount } from "./platform/rows.js";
import type { CheckedUse, NodeRef } from "@tsonic/host";
import { input } from "./plan.js";
import { concat, decimal, join, join3, join4, join5, join6, slice } from "./text.js";
import { Place, Alias, emitAddress } from "./arguments.js";
import type { Frame } from "./frame.js";
import type { Body } from "./body.js";

class Initializer {
    readonly text: string;
    readonly inline: boolean;

    constructor(text: string, inline: boolean) {
        this.text = text;
        this.inline = inline;
    }
}

export class PendingResult {
    value: string | null;
    release: string | null;

    constructor() {
        this.value = null;
        this.release = null;
    }
}

function emitInitializer(emitter: mut<Body>, ctx: Frame, site: NodeRef): Initializer {
    const useRead = ctx.use(site);
    const use = useRead.value();
    const first = rowCount(emitter.pending);
    if (use.kind() !== "DeclareLocal" && use.kind() !== "BindLocal") {
        const expression = emitter.expression(ctx, site, null, false);
        if (rowCount(emitter.pending) === first) return new Initializer(expression, true);
        return new Initializer(emitProtect(emitter, first, concat(expression, ";")), false);
    }
    const nodeRead = ctx.source.value().node(site);
    const node = nodeRead.value();
    const children = node.children();
    const name = emitter.local(ctx, site);
    const boxed = item(emitter.plan.entries, ctx.id).isBoxed(site);
    if (use.kind() === "DeclareLocal") return new Initializer(join3("let ", name, (boxed ? " = []" : "")), true);
    const source = children.at(children.count() - 1);
    let bindings = name;
    let assignment = "";
    let immutable = node.kind() === "Const" && use.releaseKind() === null;
    const slot = use.localAccess() === "Mut" ? editRow(emitter.plan.entries, ctx.id).loan(ctx.program, emitter.plan.homes, site) : null;
    if (slot !== null && emitter.plan.homes.at(slot).indirect) {
        const location = emitAddress(emitter, ctx, source, false, true);
        if (location.key === null) return new Initializer(emitter.fail(ctx, source, "Borrowed initializer requires addressable storage"), false);
        const home = emitter.plan.homes.at(slot);
        const fixed = !home.dynamic && home.selector !== null;
        const key = fixed ? location.key : join3(emitter.plan.prefix, "slot", decimal(node.span().start()));
        appendRow(emitter.aliases, new Alias(site, new Place(name, key, "")));
        if (!fixed) bindings = join3(bindings, ", ", key);
        assignment = join4(name, " = ", location.withSetup(location.base), (fixed ? "" : join4(", ", key, " = ", location.key)));
        immutable = true;
    } else {
        const value = emitter.expression(ctx, source, use.type(), false);
        assignment = join3(name, " = ", (boxed ? join3("[", value, "]") : value));
    }
    if (rowCount(emitter.pending) > first) {
        return new Initializer(join4("let ", bindings, "; ", emitProtect(emitter, first, concat(assignment, ";"))), false);
    }
    return new Initializer(concat((immutable ? "const " : "let "), assignment), true);
}

export function emitBindingCleanup(emitter: mut<Body>, ctx: Frame, site: NodeRef, value: string): string | null {
    const useRead = ctx.use(site);
    const use = useRead.value();
    if (use.releaseKind() === null || use.releaseRole() !== "Binding") return null;
    const drop = symbol(ctx.program, emitter.plan, ctx.id, site, use.releaseStorage());
    return drop === null ? null : concat(join3("if (", value, " !== void 0) "), join4(drop, "(", value, ");"));
}

function emitLocalCleanup(emitter: mut<Body>, ctx: Frame, site: NodeRef): string | null {
    const useRead = ctx.use(site);
    const use = useRead.value();
    if (use.kind() !== "BindLocal" && use.kind() !== "DeclareLocal") return null;
    const name = emitter.local(ctx, site);
    const value = concat(name, item(emitter.plan.entries, ctx.id).isBoxed(site) ? "[0]" : "");
    return emitBindingCleanup(emitter, ctx, site, value);
}

function emitBlock(emitter: mut<Body>, ctx: Frame, site: NodeRef, indent: string): string {
    const nodesRead = ctx.source.value().node(site);
    const nodes = nodesRead.value().children();
    let lines = createList<string>();
    appendRow(lines, "{");
    let releases = createList<string>();
    let pad = concat(indent, "    ");
    if (!emitter.nested && site.same(ctx.entry.value().body())) {
        const functionRow = ctx.source.value().node(ctx.entry.value().functionNode());
        const children = functionRow.value().children();
        let position: uint32 = 0;
        for (let i: uint32 = 0; i <= children.count(); i += 1) {
            const source = i === 0 ? ctx.entry.value().functionNode() : children.at(i - 1);
            if (i !== 0 && ctx.source.value().node(source).value().kind() !== "Parameter") continue;
            let value = emitter.receiver;
            if (i !== 0) {
                const proc = item(emitter.plan.entries, ctx.id);
                value = concat(input(emitter.plan, proc, position), proc.boxedParameter(position) ? "[0]" : "");
                position += 1;
            }
            const cleanup = emitBindingCleanup(emitter, ctx, source, value);
            if (cleanup === null) continue;
            appendRow(releases, cleanup);
            appendRow(lines, concat(pad, "try {"));
            pad = concat(pad, "    ");
        }
        if (ctx.program.declaration(item(emitter.plan.entries, ctx.id).declaration).value().functionKind() === "Generator") appendRow(lines, concat(pad, "yield;"));
    }
    for (let i: uint32 = 0; i < nodes.count() && emitter.plan.diagnostic === null; i += 1) {
        const child = nodes.at(i);
        appendRow(lines, concat(pad, emitStatement(emitter, ctx, child, pad)));
        const cleanup = emitLocalCleanup(emitter, ctx, child);
        if (cleanup === null) continue;
        appendRow(releases, cleanup);
        appendRow(lines, concat(pad, "try {"));
        pad = concat(pad, "    ");
    }
    for (let i = rowCount(releases); i > 0; i -= 1) {
        pad = slice(pad, 4, unitLength(pad));
        appendRow(lines, concat(pad, "} finally {"));
        appendRow(lines, join3(pad, "    ", item(releases, i - 1)));
        appendRow(lines, concat(pad, "}"));
    }
    appendRow(lines, concat(indent, "}"));
    return join(lines, "\n");
}

export function emitProtect(emitter: mut<Body>, first: uint32, code: string): string {
    if (rowCount(emitter.pending) === first) return code;
    let actions = createList<string>();
    while (rowCount(emitter.pending) > first) appendRow(actions, popRow(emitter.pending));
    return join5("try { ", code, " } finally { ", join(actions, " "), " }");
}

export function emitStatement(emitter: mut<Body>, ctx: Frame, site: NodeRef, indent: string): string {
    if (emitter.depth >= 384) {
        emitter.plan.refuse("JS_LIMIT", "Statement nesting exceeds the Node emission limit", ctx.id, site);
        return "";
    }
    emitter.depth += 1;
    const first = rowCount(emitter.pending);
    const text = emitControl(emitter, ctx, site, indent);
    emitter.depth -= 1;
    return emitProtect(emitter, first, text);
}

export function emitReturned(emitter: mut<Body>, ctx: Frame, site: NodeRef): string {
    const indirect = emitter.plan.homes.at(emitter.returnHome).indirect;
    if (!indirect) {
        const expression = emitter.expression(ctx, site, ctx.result, false);
        if (rowCount(emitter.regions) === 0 || !emitter.ownedResult) return expression;
        const release = symbol(ctx.program, emitter.plan, ctx.id, site, ctx.result);
        if (release === null) return expression;
        return join5("(", emitReserve(emitter, release), " = ", expression, ")");
    }
    const address = emitAddress(emitter, ctx, site, false, true);
    if (address.key === null) return emitter.fail(ctx, site, "Mutable result needs a stable home");
    if (!emitter.plan.homes.at(emitter.returnHome).dynamic && emitter.plan.homes.at(emitter.returnHome).selector !== null) return address.withSetup(address.base);
    const base = emitter.temp();
    return concat(join6("(", address.setup, base, " = ", address.base, ", "),
            join6(emitter.plan.prefix, "out[0] = ", address.key, ", ", base, ")"));
}

function emitReserve(emitter: mut<Body>, release: string): string {
    const last = rowCount(emitter.regions) - 1;
    const prior = item(emitter.regions, last).value;
    const name = prior === null ? emitter.temp() : prior;
    let region: mut<PendingResult> = editRow(emitter.regions, last);
    region.value = name;
    region.release = release;
    return name;
}

function emitProtectedStatement(emitter: mut<Body>, ctx: Frame, site: NodeRef, indent: string): string {
    const partsRead = ctx.source.value().node(site);
    const parts = partsRead.value().children();
    const final = ctx.source.value().node(parts.at(parts.count() - 1)).value().kind() === "Finally";
    if (final) appendRow(emitter.regions, new PendingResult());
    let result = concat("try ", emitStatement(emitter, ctx, parts.at(0), indent));
    for (let i: uint32 = 1; i < parts.count(); i += 1) {
        const clauseRead = ctx.source.value().node(parts.at(i));
        const clause = clauseRead.value();
        const body = clause.children();
        const block = body.at(body.count() - 1);
        if (clause.kind() !== "Finally") {
            result = concat(result, body.count() === 2 ? join3(" catch (", emitter.local(ctx, body.at(0)), ") ") : " catch ");
            result = concat(result, emitStatement(emitter, ctx, block, indent));
            continue;
        }
        // A return *from* this finalizer belongs to the enclosing region.
        const current = popRow(emitter.regions);
        if (current.value === null || current.release === null) {
            result = join3(result, " finally ", emitStatement(emitter, ctx, block, indent));
            continue;
        }
        const pending = current.value;
        const release = current.release;
        const pad = concat(indent, "    ");
        const inner = concat(pad, "    ");
        let lines = createList<string>();
        appendRow(lines, " finally {");
        appendRow(lines, concat(pad, "try {"));
        appendRow(lines, concat(inner, emitStatement(emitter, ctx, block, inner)));
        if (rowCount(emitter.regions) !== 0) appendRow(lines, join5(inner, emitReserve(emitter, release), " = ", pending, ";"));
        appendRow(lines, join3(inner, pending, " = void 0;"));
        appendRow(lines, concat(pad, "} finally {"));
        appendRow(lines, join4(inner, "if (", pending, " !== void 0) {"));
        appendRow(lines, join6(inner, "    ", release, "(", pending, ");"));
        appendRow(lines, join4(inner, "    ", pending, " = void 0;"));
        appendRow(lines, concat(inner, "}"));
        appendRow(lines, concat(pad, "}"));
        appendRow(lines, concat(indent, "}"));
        result = concat(result, join(lines, "\n"));
    }
    return result;
}

function emitLoop(emitter: mut<Body>, ctx: Frame, use: CheckedUse, indent: string): string {
    const init = use.loopInitializer();
    const test = use.loopTest();
    const step = use.loopStep();
    const initial = init === null ? new Initializer("", true) : emitInitializer(emitter, ctx, init);
    const cleanup = init === null ? null : emitLocalCleanup(emitter, ctx, init);
    const outside = !initial.inline || cleanup !== null;
    const first = rowCount(emitter.pending);
    const condition = test === null ? "" : emitter.expression(ctx, test, null, false);
    const guard = rowCount(emitter.pending) === first ? null : emitProtect(emitter, first, join3("if (!(", condition, ")) break;"));
    const update = step === null ? new Initializer("", true) : emitInitializer(emitter, ctx, step);
    const pad = join3(indent, (outside ? "    " : ""), (cleanup !== null ? "    " : ""));
    const inside = concat(pad, "    ");
    const prior = emitter.continueLabel;
    const label = update.inline ? null : join3(emitter.plan.prefix, "step", decimal(ctx.source.value().node(use.node()).value().span().start()));
    emitter.continueLabel = label;
    const expanded = guard !== null || label !== null;
    const body = emitStatement(emitter, ctx, use.loopBody(), expanded ? inside : pad);
    emitter.continueLabel = prior;
    const check = guard === null ? condition : "";
    const head = ctx.source.value().node(use.node()).value().kind() === "While" ? join3("while (", (check === "" ? "true" : check), ")")
        : concat(join3("for (", (outside ? "" : initial.text), "; "),
            join4(check, "; ", (update.inline ? update.text : ""), ")"));
    let loop = concat(head, " ");
    if (!expanded) loop = concat(loop, body);
    else {
        loop = concat(loop, "{\n");
        if (guard !== null) loop = join4(loop, inside, guard, "\n");
        loop = join5(loop, inside, (label === null ? "" : concat(label, ": ")), body, "\n");
        if (!update.inline) loop = join4(loop, inside, update.text, "\n");
        loop = join3(loop, pad, "}");
    }
    if (!outside) return loop;
    const start = join6("{\n", indent, "    ", initial.text, (initial.inline ? ";" : ""), "\n");
    if (cleanup === null) return join6(start, pad, loop, "\n", indent, "}");
    return concat(concat(join3(start, indent, "    try {\n"), join4(pad, loop, "\n", indent)),
            concat(join4("    } finally {\n", pad, cleanup, "\n"), join4(indent, "    }\n", indent, "}")));
}

function emitControl(emitter: mut<Body>, ctx: Frame, site: NodeRef, indent: string): string {
    const nodeRead = ctx.source.value().node(site);
    const node = nodeRead.value();
    const syntax = node.kind();
    if (syntax === "Block") return emitBlock(emitter, ctx, site, indent);
    const useRead = ctx.use(site);
    const use = useRead.value();
    const role = use.kind();
    const parts = node.children();
    if (role === "Return") {
        if (parts.count() === 0) return !emitter.nested && item(emitter.plan.entries, ctx.id).constructorBody ? join3("return ", emitter.receiver, ";") : "return;";
        return join3("return ", emitReturned(emitter, ctx, parts.at(0)), ";");
    }
    if (role === "Yield") return join3("yield ", emitter.expression(ctx, parts.at(0), ctx.result, false), ";");
    if (role === "Throw") return join3("throw ", emitter.expression(ctx, parts.at(0), null, false), ";");
    if (role === "Break") return "break;";
    if (role === "Continue") return emitter.continueLabel === null ? "continue;" : join3("break ", emitter.continueLabel, ";");
    if (role === "Branch" && syntax === "If") {
        const first = rowCount(emitter.pending);
        let test = emitter.expression(ctx, parts.at(0), null, false);
        const scoped = rowCount(emitter.pending) !== first;
        const pad = scoped ? concat(indent, "    ") : indent;
        let start = "";
        if (scoped) {
            const saved = emitter.temp();
            start = join5("{\n", pad, emitProtect(emitter, first, join4(saved, " = ", test, ";")), "\n", pad);
            test = saved;
        }
        const then = emitStatement(emitter, ctx, parts.at(1), pad);
        const other = parts.count() === 3 ? concat(" else ", emitStatement(emitter, ctx, parts.at(2), pad)) : "";
        return concat(join3(start, "if (", test), join4(") ", then, other, (scoped ? join3("\n", indent, "}") : "")));
    }
    if (role === "Branch" && (syntax === "While" || syntax === "For")) return emitLoop(emitter, ctx, use, indent);
    if (role === "Try") return emitProtectedStatement(emitter, ctx, site, indent);
    if (role === "Discard" || role === "DeclareLocal" || role === "BindLocal") {
        const initial = emitInitializer(emitter, ctx, site);
        return concat(initial.text, (initial.inline ? ";" : ""));
    }
    return emitter.fail(ctx, site, concat("Unsupported statement ", role));
}
