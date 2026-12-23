import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

// The package that a file belongs to.
export function packageOf(file) {
    for (let folder = dirname(file); ; folder = dirname(folder)) {
        const path = join(folder, "package.json");
        if (existsSync(path)) {
            const bytes = readFileSync(path), { name, version } = JSON.parse(bytes);
            if (name !== undefined && version !== undefined) return { folder, name, version, bytes };
        }
        if (folder === dirname(folder)) return null;
    }
}

// The place of a package from the folder of the application. It is part of the identity.
export const placeOf = (folder, application) => relative(application, folder).replaceAll("\\", "/");

// Two copies of one version in different places are two instances.
export const instanceOf = ({ name, version, place }) => name + "@" + version + (place === "" ? "" : ":" + place);
