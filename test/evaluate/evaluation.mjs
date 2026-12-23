import { before } from "node:test";
import { fromBits, load } from "../program/build.mjs";

let client;
before(async () => { client = await load(); });
const names = ["int32", "uint64", "float64"], plenty = 4_000_000_000;

// Evaluates a function without inputs in the compiler. The program can still be printed.
export function evaluate(program, body) {
    const session = client.begin(program.builder, body, client.createAccount(plenty, plenty, plenty));
    const outcome = client.go(session), fault = client.fault(session), steps = client.usedSteps(session);
    if (outcome !== "produced") return { outcome: outcome + ": " + fault, value: null, steps };
    if (client.store(session) !== "stored") throw new Error("The result is not a constant");
    return { outcome, value: read(client.stored(session)), steps };

    // An array that is filled is { filled: { position: value } }.
    function read(id) {
        const form = client.form(session, id), type = client.typeOf(session, id);
        const parts = () => Array.from({ length: client.partCount(session, id) }, (_, at) => read(client.partAt(session, id, at)));
        if (form === "aggregate") return parts();
        if (form === "filled") return { filled: Object.fromEntries(parts().map((value, at) => [client.changeAt(session, id, at), value])) };
        const name = names.find(name => program[name] === type);
        if (form !== "scalar" || name === undefined) throw new Error("Unexpected part " + form);
        return fromBits(name, client.high(session, id), client.low(session, id));
    }
}
