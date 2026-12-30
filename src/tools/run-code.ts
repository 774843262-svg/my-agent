import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { report, runSandboxed } from "../sandbox/run.ts";
import { defineTool, failure } from "./types.ts";

const commands = {
  python: 'exec python3 -c "$1"',
  javascript: 'exec node --input-type=module -e "$1"',
};
const chart = 'font.family: Arial, Arial Unicode MS\naxes.unicode_minus: False\nsavefig.dpi: 160\nfigure.autolayout: True\nbackend: Agg\n';

/** `packages` is a folder with Python libraries the user installed for the agent. */
export function runCode(packages: string) {
  const extras = () => existsSync(join(packages, "pandas"));
  return defineTool({
    name: "run_code",
    description: "Write and run a Python or JavaScript program in the sandbox, starting in the workspace. Use it for calculations, data analysis, charts and file processing instead of guessing results. Print what you need to see. There is no network. Only the workspace and $TMPDIR can be written, not /tmp. "
      + (extras() ? "Python has numpy, pandas, matplotlib and Pillow. Save charts as PNG files in the workspace." : "Only the standard library is available.") + " Timeout defaults to 60 seconds.",
    risk: "exec",
    schema: z.strictObject({ language: z.enum(["python", "javascript"]), code: z.string().min(1).max(200_000), timeout_sec: z.int().min(1).max(600).optional() }),
    preview: ({ language, code }) => "# " + (language === "python" ? "Python" : "JavaScript") + "\n" + code,
    async execute({ language, code, timeout_sec = 60 }, ctx) {
      const use = language === "python" && extras();
      // The sandbox compares real paths.
      const library = use ? realpathSync.native(packages) : packages;
      try {
        return report(await runSandboxed({
          root: ctx.workspaceRoot, command: (use ? 'printf %s "$2" > "$TMPDIR/matplotlibrc"; cp "$PYTHONPATH"/.matplotlib/fontlist-*.json "$TMPDIR" 2>/dev/null; export MPLCONFIGDIR="$TMPDIR" MATPLOTLIBRC="$TMPDIR/matplotlibrc"; ' : "") + commands[language],
          args: [code, chart], timeout: timeout_sec, signal: ctx.signal,
          env: { PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1", ...(use && { PYTHONPATH: library }) },
          ...(use && { access: { read: [library] } }),
        }));
      } catch {
        return failure("Code was not run: macOS sandbox unavailable or unsafe workspace.");
      }
    },
  });
}
