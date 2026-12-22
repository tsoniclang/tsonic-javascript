import { checkSource } from "@tsonic/host";
import { emitJavaScript } from "@tsonic/javascript";
import * as input from "../../dist/compiler/input.js";
import * as output from "../../dist/compiler.js";

export function loadSeed() { return {...input,...output,checkSource,emitJavaScript}; }
