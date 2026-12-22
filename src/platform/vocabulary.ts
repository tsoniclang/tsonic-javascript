export type MutexOperation = "create" | "acquire" | "unlock" | "dispose";
export type Profile = "Node" | "NodeWorker";
export type Convention = "Values" | "Locations";
export type JavaScriptArgument = "Direct" | "Cell" | "Location";
export type JavaScriptResult = "Direct" | "Location";
export type TargetCode = "JS_ROOT" | "JS_NAME" | "JS_PROVIDER" | "JS_LOCATION" | "JS_OPERATION" | "JS_LIMIT";
