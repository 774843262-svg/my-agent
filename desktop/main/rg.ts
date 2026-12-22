import { join } from "node:path";

/** Stands in for @vscode/ripgrep in the bundle, where the binary ships next to the code. */
export const rgPath = join(import.meta.dirname, "bin", "rg");
