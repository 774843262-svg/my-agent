import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { protectedPath } from "./sensitive.ts";

function check(root: string, path: string, write: boolean) {
  if (path !== root && !path.startsWith(root + sep)) throw new Error("Outside workspace");
  if (protectedPath.test(path) || (write && /\/\.git(\/|$)/i.test(path))) throw Error("Protected path");
}

export function guardedPath(root: string, input: string, write = false): string {
  let path = resolve(root, input);
  check(root, path, write);
  const missing: string[] = [];
  // lstat stops at dangling links so realpath will reject them.
  while (!lstatSync(path, { throwIfNoEntry: false })) {
    if (path === root) throw new Error("Workspace missing");
    missing.push(basename(path));
    path = dirname(path);
  }
  const real = join(realpathSync.native(path), ...missing.reverse());
  check(root, real, write);
  return real;
}
