import { verify } from "@tsonic/host/build";

await verify(["src", "compiler", "command", "libraries", "scripts", "runtime"]);
