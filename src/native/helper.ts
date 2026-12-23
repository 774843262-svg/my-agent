import { existsSync } from "node:fs";
import { join } from "node:path";

/** The small native program for PDFs and for other apps' windows. Packaged next to the bundle, or left by a desktop build. */
export function helper(): string | undefined {
  return [join(import.meta.dirname, "bin/mac-helper"), join(import.meta.dirname, "../../desktop/build/app/bin/mac-helper")].find(path => existsSync(path));
}
