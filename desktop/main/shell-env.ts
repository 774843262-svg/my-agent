import { spawnSync } from "node:child_process";

const wanted = /^(PATH|LANG|LC_ALL|(https?|no|all)_proxy|MY_AGENT_\w+)$/i;

/**
 * Apps opened from Finder miss what the user set up in the shell profile, such as PATH and the API key.
 * Only the names above are copied, and the values are never shown.
 */
export function loadShellEnv(env: NodeJS.ProcessEnv = process.env, shell = env.SHELL ?? "/bin/zsh") {
  const mark = "__my_agent_env__";
  const { stdout } = spawnSync(shell, ["-ilc", `printf %s ${mark}; /usr/bin/env -0; printf %s ${mark}`], {
    env, encoding: "utf8", timeout: 6000, stdio: ["ignore", "pipe", "ignore"],
  });
  for (const entry of stdout?.split(mark)[1]?.split("\0") ?? []) {
    const [, name, value] = /^(\w+)=([\s\S]*)$/.exec(entry) ?? [];
    // Values that are already set win. PATH always is, but Finder's is only the system default.
    if (name && value !== undefined && wanted.test(name) && (name === "PATH" || env[name] === undefined)) env[name] = value;
  }
}
