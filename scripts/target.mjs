import { formats, targetSources } from "./target-sources.mjs";

export const target = {
    bootstrap: "sha512-/k8CRiofrOlihJ9TpxLUo8OscfWUnYDb1yuzSTvTWq/aNxQLVeQLLvVfzuDv4QuRqiTg6eDSTboIi6HM6rAT/A==",
    roots: ["src", "compiler", "cli", "scripts", "runtime"],
    instance: "@tsonic/javascript",
    extend: targetSources,
    contracts: [formats()],
    target: "src/index.ts",
};
