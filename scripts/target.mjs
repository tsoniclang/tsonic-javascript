import { formats, targetSources } from "./target-sources.mjs";

const input = { normalWrite: "None", failureWrite: "None", retained: false, callback: "Never", condition: "None", obligation: null };

// The released compiler knows a number type only by its import, and a function without a body by the place of its declaration.
function released({ source, text: own, rules }) {
    const text = 'import type { uint32 } from "tsonic/core";\n' + own;
    const operations = [...text.matchAll(/^export declare function (\w+)/gm)].map(({ index, 1: name }) => ({
        start: index, parameters: rules[name].inputs.map(() => input), failure: "MayFail", affinity: "Independent", reentrant: false, obligation: null,
    }));
    return { source, text, operations, revision: "javascript-format-1" };
}

const format = released(formats());

export const target = {
    bootstrap: "sha512-/k8CRiofrOlihJ9TpxLUo8OscfWUnYDb1yuzSTvTWq/aNxQLVeQLLvVfzuDv4QuRqiTg6eDSTboIi6HM6rAT/A==",
    roots: ["src", "compiler", "cli", "scripts", "runtime"],
    instance: "@tsonic/javascript",
    extend: (add, map) => targetSources((path, bytes, external) => external === null ? add(path, bytes, null) : add(path, Buffer.from(format.text), format), map),
    contracts: [format],
    target: "src/index.ts",
};
