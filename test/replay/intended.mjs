// Intended differences from 0.2.0. `reason` is the number in section 8 of docs/design/output.md, and `expected` makes
// the outcome of the new compiler from the recorded one.
const output = (...lines) => ({ runs: [{ status: 0, output: lines.join("\n") + "\n", error: null }] });
const refused = (code, place) => () => ({ result: "refused", diagnostics: [{ code, place }] });

export const intended = [
    {
        name: "closing/a-finalizer-of-a-sequence-fails-inside-a-handler", reason: 1,
        expected: recorded => ({ ...recorded, ...output(
            '{"value":10,"done":false} []', '{"done":true} [2,1]', '{"done":true} []',
            '{"value":10,"done":false} []', '{"value":20,"done":false} [2]', '{"done":true} [4,1]',
            '{"value":10,"done":false} []', "ZeroDivisor [2,1]", '{"done":true} []',
            '{"value":10,"done":false} []', '{"value":20,"done":false} [2,3]', '{"done":true} [4,1]') }),
    },
    {
        name: "closing/a-finalizer-of-a-task-fails-inside-a-handler", reason: 1,
        expected: recorded => ({ ...recorded, ...output(
            "null [2,1]", "null []", '{"ok":true,"value":30} [2,4,1]',
            "ZeroDivisor [2,1]", "null []", '{"ok":true,"value":30} [2,3,4,1]') }),
    },
    { name: "examples/driver-points-to-unknown-escapes-and-the-first", reason: 2, expected: refused("SYN11", "main.ts:2:5") },
    { name: "examples/driver-points-to-unknown-escapes-and-the-first-2", reason: 3, expected: refused("SYN12", "main.ts:3:3") },
];
