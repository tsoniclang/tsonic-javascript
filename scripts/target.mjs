import { targetSources, formats } from "./target-sources.mjs";

export const target = {
    bootstrap: "dd1f2cb1a6f870d39d11cb9bbdb296c7a8b1122d6aedc4ceb649af88e07c48e8",
    roots: ["src", "compiler", "cli", "scripts", "runtime"],
    instance: "@tsonic/javascript",
    extend: targetSources,
    contracts: [formats()],
    bridges: ["src/compiler.ts"],
    target: "src/index.ts",
};
