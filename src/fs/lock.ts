import { mkdirSync, rmdirSync, statSync } from "node:fs";
import { dirname } from "node:path";

/** Runs `work` while holding `path`.lock. mkdir is atomic on every file system, including exFAT. */
export function withLock<T>(path: string, work: () => T): T {
  const lock = path + ".lock";
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  for (let attempt = 0; ; attempt++) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt >= 100) throw error;
      try {
        if (Date.now() - statSync(lock).mtimeMs > 10_000) rmdirSync(lock);
      } catch {
        // Another process released it first.
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    return work();
  } finally {
    rmdirSync(lock);
  }
}
