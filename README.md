# my-agent

A Node.js 24 TypeScript coding assistant with an OpenAI-compatible client, Chinese CLI, and resumable JSONL sessions.

## Quick start

Install Node.js 24 and pnpm. ripgrep comes with the dependencies. Set `MY_AGENT_API_KEY` in your environment. The default provider is DeepSeek. Override it with `MY_AGENT_BASE_URL` and `MY_AGENT_MODEL`. Sessions use `~/.my-agent/sessions` unless you set `MY_AGENT_DATA_DIR` to another data directory.

```sh
pnpm install --frozen-lockfile
node src/main.ts --workspace ./tests/fixtures/demo-repo
node src/main.ts --workspace ./tests/fixtures/demo-repo --resume SESSION_ID
```

Try asking the agent to fix the cart discount and run the tests. Use a copy to preserve the failing fixture. Type `/help` or `/exit`. Ctrl+C cancels a turn or exits when idle.

## Security

The agent masks recognized phone numbers, identity numbers, payment cards, email addresses and credentials before sending messages and recording turns. The reversible mapping lives only in memory. Replies show labels such as `〔手机号 1〕`. After a restart, read the file again to get fresh placeholders. Existing session files are not retroactively scrubbed. Keep `MY_AGENT_DATA_DIR` outside the workspace. Session headers include the workspace and model.

Only search patterns and edit text can recover private values. Search treats recovered text literally. An edit can reuse a secret only in a file that already contains it. Paths, globs and commands cannot contain placeholders. The terminal shows the actual proposed edit, including restored values. Review it privately. File tools check paths, symlinks and sensitive names. Existing files require a prior read and an unchanged digest.

Shell execution requires macOS Seatbelt and fails closed when unavailable. Commands can read system and selected toolchain directories and write in the workspace and a fresh private temporary directory. Sensitive names, Git hooks and configuration have additional restrictions. Commands cannot create hard links or move `.git`. Git can read `.git/config`, and its output is still redacted. The global Git config is not visible, so commits need an identity in the repository.

Use `y` to approve once or `n` to deny. For offline commands only, `a` remembers the exact command and timeout for this run. A repeated command can execute changed project code. Network access, including loopback, is disabled by default. A command requesting `network: true` always requires separate approval and can transmit accessible data. Offline commands can still damage workspace files.

Audit records in `audit/<sessionId>.jsonl` contain timestamps, processing points, types, counts, actions and tool decisions. They omit arguments, paths, hashes and original values. An audit write failure stops the step. Detection is heuristic. Encoded, split, truncated or unfamiliar secrets can escape detection. Review what you share and use trusted workspaces.

## Tests

Run `pnpm typecheck` and `pnpm test`. The adapter tests need permission to listen on localhost. The demo has one intentional failure, excluded from Vitest. Run it with `cd tests/fixtures/demo-repo && node --test`.
