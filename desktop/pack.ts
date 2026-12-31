import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses";
import { packager } from "@electron/packager";
import { checkCua } from "./fetch-cua.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The same cache variable that Electron's own installer reads.
const cacheRoot = process.env.electron_config_cache;

const [folder] = await packager({
  ...(cacheRoot && { download: { cacheRoot } }),
  dir: here("build/app"), out: here("dist"), name: "my-agent", icon: here("assets/icon.icns"),
  appBundleId: "local.my-agent", appCategoryType: "public.app-category.developer-tools",
  platform: "darwin", arch: process.arch as "arm64" | "x64", asar: false, overwrite: true, prune: false, tmpdir: false, quiet: true,
});
const app = join(folder!, "my-agent.app");

// Without these switches another program could start the app as plain Node, or attach a debugger to it.
// Automated tests need the debugger, so `--inspectable` leaves them on.
if (!process.argv.includes("--inspectable")) {
  await flipFuses(app, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  });
}
// Signed for this Mac only. Sharing the app would need an Apple developer certificate.
execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", app]);
execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]);
// Signing must leave the helper with its own signature, which its permission belongs to.
checkCua(join(app, "Contents/Resources/app/cua"));
console.log(app);
