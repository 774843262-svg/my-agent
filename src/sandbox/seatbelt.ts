import { accessSync, constants, existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { childEnv } from "../security/env-allowlist.ts";
import { seatbeltPattern } from "../security/sensitive.ts";

// DNS and the system certificate check, only for approved network commands.
const networkRules = `(allow network* (remote ip) (local ip))
(allow network-outbound (literal "/private/var/run/mDNSResponder"))
(allow mach-lookup (global-name "com.apple.TrustEvaluationAgent"))`;
export const executable = "/usr/bin/sandbox-exec";

function toolchains() {
  const home = realpathSync.native(homedir());
  const roots = new Set<string>();
  function local(path: string) {
    return path.startsWith(home + "/");
  }
  for (const suffix of [".nvm", ".cache/node/corepack", "Library/pnpm", ".local/share/pnpm", ".npm"]) roots.add(join(home, suffix));
  for (const entry of new Set(process.env.PATH?.split(":"))) {
    if (!entry.startsWith("/") || !local(resolve(entry))) continue;
    try {
      const bin = realpathSync.native(entry);
      if (!local(bin)) continue;
      roots.add(bin);
      for (const link of readdirSync(bin, { withFileTypes: true })) {
        if (!link.isSymbolicLink()) continue;
        try {
          const target = realpathSync.native(join(bin, link.name));
          if (!local(target) || !statSync(target).isFile()) continue;
          const parent = dirname(target);
          let root = basename(parent) === "bin" ? dirname(parent) : target;
          for (let dir = parent; local(dir); dir = dirname(dir)) {
            if (existsSync(join(dir, "package.json"))) {
              root = dir;
              break;
            }
          }
          roots.add(local(root) ? root : target);
        } catch {
          // Ignore broken shims.
        }
      }
    } catch {
      // PATH may contain absent directories.
    }
  }
  return roots;
}

export interface Access {
  workspace?: "none" | "read" | "write";
  /** Extra readable paths. */
  read?: string[];
}

export function sandbox(root: string, command: string, network: boolean, { workspace: access = "write", read = [] }: Access = {}) {
  if (process.platform !== "darwin") throw Error("macOS sandbox unavailable");
  accessSync(executable, constants.X_OK);
  const env = childEnv();
  if (!network) {
    for (const name of Object.keys(env)) if (/_proxy$/i.test(name)) delete env[name];
  }
  const paths = [...toolchains(), ...read];
  if (access === "read") paths.push(root);
  if (paths.some(path => path === homedir())) throw Error("Unsafe toolchain root");
  const temp = mkdtempSync(join(realpathSync.native(tmpdir()), "agent-"));
  // The global Git config is outside the sandbox and may name credential helpers.
  env.GIT_CONFIG_GLOBAL = "/dev/null";
  // Git still looks for ~/.config/git/ignore and attributes, and warns when it cannot read them.
  Object.assign(env, {
    GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "core.excludesFile", GIT_CONFIG_VALUE_0: "/dev/null",
    GIT_CONFIG_KEY_1: "core.attributesFile", GIT_CONFIG_VALUE_1: "/dev/null",
  });
  env.TMPDIR = env.TMP = env.TEMP = temp;
  const params: string[] = [];
  function param(path: string) {
    const key = "P" + params.length;
    params.push("-D", key + "=" + path);
    return '(param "' + key + '")';
  }
  const writable = (access === "write" ? [root, temp] : [temp]).map(path => "(subpath " + param(path) + ")").join(" ");
  const ancestors = new Set<string>();
  for (let dir of [...(access === "write" ? [root] : []), temp, ...paths]) {
    while (dir !== "/") {
      dir = dirname(dir);
      ancestors.add(dir);
    }
  }
  const profile = `(version 1)
(deny default)
(allow process-exec* process-fork sysctl-read)
(deny process-exec* (literal "/usr/bin/open") (literal "/usr/bin/osascript") (literal "/bin/launchctl")
  (literal "/usr/bin/security") (literal "/usr/bin/pbpaste") (literal "/usr/bin/pbcopy"))
(allow signal (target same-sandbox))
(allow process-info* (target self))
(allow mach-lookup (global-name "com.apple.system.logger") (global-name "com.apple.system.notification_center"))
(allow file-read-metadata ${[...ancestors].map(p => "(literal " + param(p) + ")").join(" ")})
(allow file-read* file-map-executable
  (subpath "/usr") (subpath "/bin") (subpath "/sbin") (subpath "/System")
  (subpath "/Library") (subpath "/opt") (subpath "/private/etc") (subpath "/dev")
  (subpath "/private/var/select") (subpath "/private/var/db/timezone") (subpath "/private/var/db/dyld")
  (literal "/") (literal "/etc") (literal "/var") (literal "/tmp")
  ${paths.map(p => "(subpath " + param(p) + ")").join(" ")}
  ${writable})
(deny file-read* file-map-executable (subpath "/System/Volumes/Data") (subpath "/Library/Keychains"))
(allow file-write* ${writable} (literal "/dev/null"))
(deny file-read* file-write* (literal "/dev/tty"))
(deny file-link)
(deny file-write-unlink (regex #"/[.][gG][iI][tT]$"))
(deny file-read* file-map-executable (regex #"${seatbeltPattern(false)}"))
(allow file-read* (subpath "/private/etc/ssl") (subpath "/usr") (subpath "/System/Library") (subpath "/Library/Frameworks") (subpath "/opt"))
(deny file-write* (regex #"${seatbeltPattern(true)}"))
${network ? networkRules : ""}`;
  return {
    env, args: ["-p", profile, ...params, "/bin/bash", "-c", command],
    cleanup: () => rmSync(temp, { recursive: true, force: true }),
  };
}
