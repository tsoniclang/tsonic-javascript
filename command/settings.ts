// The fields of `js` in `tsonic.json`.
import { Plan } from "@command/project/plan";
import { Fields } from "@command/settings/fields";
import { TextValue } from "@command/settings/value";

// Reads the fields. The result says whether the output can start threads.
export function configure(own: mut<Fields>, plan: mut<Plan>): boolean {
    let exports = own.object("exports");
    if (exports !== null) {
        for (const path of exports.names()) {
            const module = new TextValue(path, exports.place(path));
            const names = exports.texts(path);
            if (names.count === 0) exports.refuse(module.at, "At least one function has to be named.");
            for (const name of names) plan.entry(module, name.text);
        }
        own.absorb(exports);
    }
    const worker = own.truth("worker");
    return worker !== null && worker.value;
}
