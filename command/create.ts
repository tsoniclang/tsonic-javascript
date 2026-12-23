// The files of a new package for JavaScript.
import { NewFile } from "@command/target";

const packageText = `{
    "private": true,
    "type": "module"
}
`;

// The editor opens the file for this target if there is one.
const editorText = `{
    "compilerOptions": {
        "module": "nodenext",
        "moduleSuffixes": [".js", ""],
        "allowImportingTsExtensions": true,
        "noEmit": true
    },
    "include": ["src"]
}
`;

export function created(): NewFile[] {
    let files: NewFile[] = [];
    files.add(new NewFile("package.json", packageText));
    files.add(new NewFile("tsconfig.json", editorText));
    return move(files);
}
