import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync, statSync } from "node:fs";
import { isUtf8 } from "node:buffer";

export type FileState = Map<string, string>;

export function hash(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function readBytes(path: string) {
  if (!statSync(path).isFile()) throw new Error("Expected a regular file");
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const { mode, size } = fstatSync(fd);
    if (size > 10 * 1024 * 1024) throw new Error("File exceeds 10 MB");
    const bytes = Buffer.alloc(size);
    let n = 0;
    while (n < size) {
      const count = readSync(fd, bytes, n, size - n, null);
      if (!count) throw new Error("File changed during read");
      n += count;
    }
    if (fstatSync(fd).size !== size) throw new Error("File changed during read");
    return { mode, bytes };
  } finally {
    closeSync(fd);
  }
}

export function snapshot(path: string) {
  const { mode, bytes } = readBytes(path);
  if (!isUtf8(bytes) || bytes.includes(0)) throw new Error("Expected UTF-8 text");
  const raw = bytes.toString();
  const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
  return { mode, bom, text: raw.slice(bom.length), digest: hash(bytes) };
}
