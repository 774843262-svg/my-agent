import { constants, copyFileSync, mkdirSync, realpathSync, statSync } from "node:fs";
import { basename, extname, join, relative, sep } from "node:path";
import { guardedPath } from "../security/workspace-guard.ts";

const FOLDER = "附件";
const MAX = 100 * 1024 * 1024;

/** Makes files the user picked readable for the agent. Files outside the project are copied into it. Returns paths inside the project. */
export function attach(root: string, paths: string[]) {
  return paths.map(path => {
    const source = realpathSync.native(path);
    const info = statSync(source);
    const name = basename(source);
    if (!info.isFile()) throw Error("只能添加文件，不能添加文件夹：" + name);
    if (info.size > MAX) throw Error("文件超过 100 MB：" + name);
    if (source.startsWith(root + sep)) {
      const inside = relative(root, source);
      guardedPath(root, inside);
      return inside;
    }
    const extension = extname(name);
    const stem = name.slice(0, name.length - extension.length);
    for (let n = 1; n < 1000; n++) {
      const inside = join(FOLDER, n === 1 ? name : stem + " " + n + extension);
      // Refuses names the agent may not read, such as .env and keys.
      const target = guardedPath(root, inside, true);
      mkdirSync(join(root, FOLDER), { recursive: true });
      try {
        copyFileSync(source, target, constants.COPYFILE_EXCL);
        return inside;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    throw Error("同名的附件太多：" + name);
  });
}
