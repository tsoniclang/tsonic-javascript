import { formats, targetSources } from "./target-sources.mjs";

const input = { normalWrite: "None", failureWrite: "None", retained: false, callback: "Never", condition: "None", obligation: null };

// The functions without a body by the places of their declarations.
function placed({ source, text, rules }) {
    const operations = [...text.matchAll(/^export declare function (\w+)/gm)].map(({ index, 1: name }) => ({
        start: index, parameters: rules[name].inputs.map(() => input), failure: "MayFail", affinity: "Independent", reentrant: false, obligation: null,
    }));
    return { source, text, operations, revision: "javascript-format-1" };
}

function extended(format) {
    return (add, map) => targetSources((path, bytes, external) => external === null ? add(path, bytes, null) : add(path, Buffer.from(format.text), format), map);
}

// The released compiler knows a number type only by its import.
const own = formats(), format = placed({ ...own, text: 'import type { uint32 } from "tsonic/core";\n' + own.text }), plain = placed(own);

export const target = {
    bootstrap: "sha512-/k8CRiofrOlihJ9TpxLUo8OscfWUnYDb1yuzSTvTWq/aNxQLVeQLLvVfzuDv4QuRqiTg6eDSTboIi6HM6rAT/A==",
    roots: ["src", "compiler", "command", "libraries", "scripts", "runtime"],
    instance: "@tsonic/javascript",
    extend: extended(format),
    contracts: [format],
    // The same for a compiler that knows the names of the language, such as the one that this repository builds.
    today: { extend: extended(plain), contracts: [plain] },
    target: "src/index.ts",
};
