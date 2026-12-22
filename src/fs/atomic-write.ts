import { randomUUID } from "node:crypto";
import { closeSync, constants, copyFileSync, fchmodSync, fsyncSync, linkSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Fails if the destination already exists. exFAT has no hard links, so fall back to an exclusive copy.
function publishNew(temp: string, path: string) {
  try {
    linkSync(temp, path);
  } catch (error) {
    if (!["ENOTSUP", "EPERM", "ENOSYS"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    copyFileSync(temp, path, constants.COPYFILE_EXCL);
  }
}

export function atomicWrite(path: string, data: Buffer, mode: number | undefined, verify: () => void) {
  const temp = join(dirname(path), ".agent-" + randomUUID());
  const fd = openSync(temp, "wx", mode === undefined ? 0o666 : 0o600);
  let published = false;
  try {
    try {
      writeFileSync(fd, data);
      if (mode !== undefined) fchmodSync(fd, mode & 0o7777);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    verify();
    if (mode === undefined) publishNew(temp, path);
    else {
      renameSync(temp, path);
      published = true;
    }
  } finally {
    if (!published) unlinkSync(temp);
  }
}
