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

Five serial hooks process user input, the outgoing model request, tool arguments, permissions and tool results. Hook errors fail closed. File tools check workspace boundaries, symlinks and sensitive names. Edits require a prior read of existing files and a matching hash. Each edit and shell command needs explicit terminal approval after argument validation and rewriting. Child processes inherit only selected environment variables for paths, user, locale, terminal, temporary files and proxies.

**Shell commands run without a sandbox**. An approved command can access files outside the workspace, including shell startup files that hold credentials. Review each command. **No content redaction yet.** Prompts, model replies and tool results may contain secrets and are sent to the provider or stored locally. Use non-sensitive projects and keep session storage outside the workspace.

## Tests

Run `pnpm typecheck` and `pnpm test`. The adapter tests need permission to listen on localhost. The demo has one intentional failure, excluded from Vitest. Run it with `cd tests/fixtures/demo-repo && node --test`.
