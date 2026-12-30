import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// DeepSeek's own macOS helper from DeepSeek Harness (MIT). It is signed and notarized by DeepSeek, so the Accessibility
// permission given to it survives updates of this app. The package's JavaScript is not used.
const VERSION = "0.4.0-rc.2";
const INTEGRITY = "EJdV3YgZmvKeTalOs6KoW7VRVQGmSORkdu5rEE2mna3o5ViLHQEP8KGi8s88NF8JhLXehH5xnM1AqSbvlYbj4w==";
const TEAM = "NAN929V4UM";

/** Downloads the pinned package once and copies the helper and its licenses into `out`. */
export async function installCua(out: string) {
  const folder = fileURLToPath(new URL("build/cua/", import.meta.url));
  const archive = join(folder, VERSION + ".tgz");
  mkdirSync(folder, { recursive: true });
  if (!existsSync(archive)) {
    const reply = await fetch(`https://registry.npmjs.org/@deepseek-ai/dsh-cua-macos/-/dsh-cua-macos-${VERSION}.tgz`);
    if (!reply.ok) throw new Error("Could not download the computer use helper: " + reply.status);
    writeFileSync(archive, Buffer.from(await reply.arrayBuffer()));
  }
  // Checked on every build, not only after downloading.
  if (createHash("sha512").update(readFileSync(archive)).digest("base64") !== INTEGRITY) {
    rmSync(archive);
    throw new Error("The computer use helper does not match its checksum. Try again to download it anew.");
  }
  const work = join(folder, "unpacked");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work);
  execFileSync("/usr/bin/tar", ["-xzf", archive, "-C", work]);
  const native = join(work, "package/native");
  const versions = join(native, "bin/darwin-" + process.arch);
  const bundle = readdirSync(versions).map(name => join(versions, name, "DSH Computer Use.app")).find(path => existsSync(path));
  if (!bundle) throw new Error("No computer use helper for this Mac");
  const target = join(out, "cua");
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  execFileSync("/usr/bin/ditto", [bundle, join(target, "DSH Computer Use.app")]);
  for (const name of ["LICENSE.cua-driver", "LICENSE.computer-use-icon"]) writeFileSync(join(target, name), readFileSync(join(native, name)));
  checkCua(target);
}

/** Fails unless the helper still carries DeepSeek's own signature. */
export function checkCua(folder: string) {
  const app = join(folder, "DSH Computer Use.app");
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", `-R=anchor apple generic and certificate leaf[subject.OU] = "${TEAM}"`, app], { stdio: ["ignore", "ignore", "inherit"] });
}
