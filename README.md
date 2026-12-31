# my-agent

A security-first coding and personal assistant agent for macOS, written in TypeScript. It has a desktop app and a terminal interface, works with OpenAI-compatible models, asks before every change by default, and masks private data before the model sees it.

![Home screen](docs/images/home.png)

By default, every change waits for your approval. The phone number in the request is masked before the model sees it.

![Approving a file edit](docs/images/approval.png)

| Privacy log | Skills and workflows |
|---|---|
| ![Privacy log](docs/images/privacy.png) | ![Plugin page](docs/images/plugins.png) |

The screenshots use sample data.

## Quick start

You need a Mac with Node.js 24 and pnpm. ripgrep comes with the dependencies. The desktop app also needs Apple's command line tools (`xcode-select --install`), and its first build downloads Electron and the helper for other apps. Set `MY_AGENT_API_KEY` in your environment. The default provider is DeepSeek. Override it with `MY_AGENT_BASE_URL` and `MY_AGENT_MODEL`. Sessions use `~/.my-agent/sessions` unless you set `MY_AGENT_DATA_DIR` to another data directory.

```sh
pnpm install --frozen-lockfile
node src/main.ts --workspace ./tests/fixtures/demo-repo
node src/main.ts --workspace ./tests/fixtures/demo-repo --resume SESSION_ID
```

Try asking the agent to fix the cart discount and run the tests. Use a copy to preserve the failing fixture. Type `/help` or `/exit`. Esc or Ctrl+C cancels a running turn. Esc at an approval prompt rejects the action and cancels the turn. Ctrl+C exits when idle.

## Desktop app

```sh
pnpm desktop        # build and run
pnpm desktop:pack   # build desktop/dist/my-agent-darwin-*/my-agent.app
```

The desktop app and the terminal share the same kernel and data directory. `src/session/open-agent.ts` wires both. The Electron main process runs the agent. The window only draws events and sends back decisions through a small checked interface.

- The page has no Node access, no network access and cannot navigate or open windows. Every call from it is validated in the main process. File names in replies open on click. Web pages and SVG files ask first, because scripts inside them run in the browser. It can only open folders picked in the system dialog or used before.
- In conversations, real values reach the page only inside a pending approval and are dropped after the decision. Reminders, memories and scheduled tasks are your own notes and show their real text.
- An API key saved in settings is encrypted by the macOS keychain and cannot be read back by the page. Otherwise the app reads `MY_AGENT_*` and `PATH` from your login shell. Changing the service address needs confirmation in a system dialog.
- The composer sets how much runs without asking. *Ask every time* is the default. *Auto in project* runs file edits and offline commands. *Full auto* runs everything, web pages included, except operating other apps and calls that pass restored private values to an external tool or a web page. It needs confirmation in a system dialog and ends when the app quits. The kernel checks the mode before every call. Path checks, the sandbox, masking and the audit log apply in all three. Network commands in full auto can send project files as they are, without masking.
- Sessions can be renamed, pinned and moved to the Trash from the sidebar. Finished steps fold into one line that opens again on click.
- The plus button and a typed `/` open the same menu. *Goal* keeps the agent working by itself, round after round, until it reports the goal as reached, gets stuck three times on the same thing or has used 25 rounds. Stopping it, an error or a restart pauses the goal. *Plan* makes it design first: tools that change or run something are refused until you approve the plan. *Export* saves the masked conversation as a ZIP.
- Large tasks can be split among up to four helpers that work at the same time and report back. A graph in the conversation shows each branch as it works, and a click opens everything it did or stops it. Helpers can only read and search. They cannot change files or run commands, share the masking of the main conversation, and still ask before using an outside connection.

  ![Helpers and their branches](docs/images/branches.png)

- While it works, a progress card with one line of explanation and every step stays below the latest message.
- *Draw* makes illustrations, posters, icons and diagrams although the model cannot make images: it writes drawing code with a small kit for gradients, light, texture and wrapped text. Each draft is painted in a hidden page without network, then measured for text that runs off, overlaps or is hard to read, empty areas and broken coordinates. Drafts with problems go back to the agent before you are asked. Pictures are saved as PNG and SVG. These three were drawn by DeepSeek V4.1 Flash, the first and last in one draft:

  ![A shark reading at the beach, a poster and an app icon, all drawn with code](docs/images/drawings.png)

- *Spec* works from requirements: the agent writes a proposal, requirements with scenarios and a task list in the [OpenSpec](https://github.com/Fission-AI/OpenSpec) format. Nothing is written until you approve it. Tasks are ticked as they are done and checked, and the finished change is merged into the project's specs. The files pass `openspec validate --strict`.
- *Improve prompt* turns a rough request into a clear one and puts it back into the input. You decide whether to send it. Private values are masked on the way and must all come back.
- Replies can be read aloud with the voices of macOS, at 1, 1.25, 1.5, 1.75 or 2 times the speed. Nothing leaves the Mac for this.
- Select part of a reply to quote it, with a remark if you like, to hear it, or to ask about it in a side conversation. A side conversation knows what was said so far, can look things up but change nothing, and leaves the main one as it is. Its answer can be brought back with one click.

  ![A side conversation next to the main one, with a quote and an attachment in the input](docs/images/side.png)

- Python, JavaScript and shell code in a reply runs with one click, in the same offline sandbox the agent uses. The result can be handed to the agent.
- The terminal below the conversation is your own shell in the project folder, outside the sandbox. The agent cannot reach it. It is a view of its own: the window that shows replies can only paste into it, without control characters, and nothing runs until you press Return. Several lines are refused when the running program would execute them at once.
- While the agent works, Cmd+Return lines up the next message. It is sent when the turn is done.
- The ring next to the model shows how full the context is. Click it to see what fills it, set the limit or compress now. The total comes from the service, and the split is estimated.
- The little shark is someone to talk to, in one long chat of its own, under whatever name you give it. It gives its own view instead of repeating yours, and says it is an AI when asked. It can also do things later: ask for something every morning, or add it in the panel on the right. Due tasks run in that chat under the same permissions, so anything that needs approval waits for you. It may speak first, at most once a day and never at night, and you can turn that off.

  ![Chat with the little shark](docs/images/buddy.png)
- The browser beside the chat is for you and the agent together. Except in full auto, it asks before the agent opens, reads or acts on a page, and you can allow a site for the rest of the run. If the page moves to another site while you decide, nothing happens. It masks private details before they reach the model, and never types passwords or downloads files. Its sign-ins are kept apart from the app.
- Operating other apps uses the macOS helper from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (MIT), downloaded at build time against a fixed checksum. It works from the window's text rather than screenshots, because a screenshot cannot be masked. Terminals, code editors, password managers and system settings stay off limits.
- Closing the window keeps the agent and reminders running in the menu bar. Quit from there or with Cmd+Q.
- The packaged app is signed for the local Mac only. Set `electron_config_cache` to choose where the Electron download is kept. The output folder must be on a disk that supports symbolic links, so not exFAT.

## Long tasks

Replies stream over SSE with a JSON fallback. The client waits up to 120 seconds for headers and 60 seconds between bytes. A retry after partial output starts a fresh reply. The local terminal shows text as it arrives. History and storage are masked. Use `/think on` or `/think off` to change thinking mode for subsequent requests. Set `MY_AGENT_THINKING=enabled` to start with thinking enabled. Masked reasoning is saved and sent back with the conversation. Only the thinking indicator is displayed.

- A turn can take up to 100 steps. Three identical tool calls with the same result trigger a reminder. Six stop the turn after the current batch. Truncated calls never run.
- `list_files` lists up to 500 sorted paths, including dotfiles and excluding ignored and sensitive paths. `ask_user` accepts numbered choices or free text on a terminal. In a pipe the model is asked to state its assumptions and continue.
- `read_file` returns up to 2,000 lines within 48 KiB. Tool results are masked and capped at 48 KiB before entering history. Editing checks the target before requesting approval and checks again when writing.
- Workspace-root `AGENTS.md` is read on startup and resume as masked project notes (UTF-8, regular files only, first 16 KiB). Notes cannot change permissions and are excluded from session history.
- `/undo` reverses the most recent turn with successful `edit_file` changes or created documents, skipping files whose content has changed since. It removes files created by those edits. Snapshots live in memory only. Changes made by shell commands or `run_code`, and previous runs, cannot be undone.

The context budget is 1,000,000 tokens on DeepSeek, which is what its models accept, and 200,000 on other services. `MY_AGENT_CONTEXT_TOKENS` overrides it (minimum 8000). At 80% the agent prunes older tool results. If usage still exceeds half the budget it summarizes earlier messages and retains a recent tail with complete tool batches. The latest request is preserved up to 8,000 characters during summarization. `/compact` requests compression manually. A provider context-length error triggers one forced attempt. Summary requests consume tokens and are included in the turn total. Failed summaries leave pruned history in place.

Session logs append pruning and summary events. Compression reduces future requests but leaves earlier records on disk. Context percentages use provider usage when available and estimates for new messages. Very small budgets, large project notes or a failed summary can still exceed a provider limit.

## Reminders

Ask for a reminder in plain words, for example "remind me every weekday at 9". Each one needs approval and can repeat daily, on weekdays, weekly or monthly. It appears in the terminal and as a macOS notification. Use `/reminders` to list them. They fire only while the terminal agent or the desktop app is running, and missed ones appear at the next start. `reminders.json` in the data directory holds the real text, because placeholders do not survive a restart. The model only sees placeholders, and secrets are refused.

## Memory

The agent can save lasting facts with your approval, either about you (all projects) or about the current project. They load at the start of every session. `/memory` lists them with the file paths, and `/forget u1` deletes one. The files are plain Markdown in the data directory, so you can edit them. Like reminders, they hold real values locally while the model sees placeholders, and secrets are refused.

## Documents, code and other apps

- **Documents.** The agent creates Word, PDF, Excel and PowerPoint files and reads them back, along with PDFs you already have. New files need approval and can be undone. Excel formulas are worked out when the file is written, so previews show results and the agent can check them. PDF output needs the desktop app.
- **Attachments.** Drop files into the desktop window or pick them with the plus button. Files outside the project are copied to `附件` inside it. Names such as `.env` are refused.
- **Code.** `run_code` runs Python or JavaScript in the same offline sandbox as other commands, without the quoting problems of a shell command. `scripts/python-libs.sh DATA_DIR` installs pandas and matplotlib for it.
- **Other apps.** The agent can read a window and click or type in it through macOS Accessibility, which you turn on in System Settings. You can allow reading an app for the rest of the run. Every click and keystroke needs its own approval in all modes. Terminals, editors, password managers, System Settings and this app are off limits. Apps that draw their own interface, such as games, cannot be read.
- **Plans.** Longer tasks show a checklist that updates as the agent works.

## Skills and workflows

A skill is a folder with a `SKILL.md` in the [Agent Skills](https://agentskills.io) format. Thirteen were written for this project, four of them step-by-step workflows. Fourteen more come from others and are included as published, each with its licence and a link to the exact source in its folder: four official ones from Anthropic, OpenAI and Obsidian, and ten from open source authors. The plugin page labels where each skill and connection comes from. The model sees only names and descriptions until it loads one. Type `/` in the desktop composer to pick one, or create, edit, import and switch them off on the plugin page. Your own live in `skills` in the data directory. Project folders are never searched for skills.

## MCP servers

Add [Model Context Protocol](https://modelcontextprotocol.io) servers to `mcp.json` in the data directory. Install a server first, then point to it. Project folders are never searched for this file, so a cloned repository cannot start programs.

```json
{
  "mcpServers": {
    "files": {
      "command": "node",
      "args": ["/path/to/server/dist/index.js", "/path/to/project"],
      "read": ["/path/to/server"],
      "workspace": "read",
      "network": false,
      "env": []
    }
  }
}
```

Each server runs in its own Seatbelt sandbox. By default it has no network and cannot see the workspace. `workspace` accepts `none`, `read` or `write`, `read` lists extra readable paths, and `env` lists the names of variables to pass on. Every call asks for approval and shows the real arguments. `a` allows that tool for the rest of the run, except for calls that contain restored private values. Definitions and results are masked, and secrets are refused. Servers get no access to the model. If a server restarts with different tools, its calls fail until you restart the agent. `/mcp` lists servers and tools.

A remote server needs only an address: `{ "url": "https://example.com/mcp" }`. Add `"disabled": true` to keep a server without connecting to it. The plugin page lists public servers that need no account, tests a connection and caches the tool list. Servers that need a login are not supported yet.

Servers with network access can transmit whatever they can read or receive. `/undo` does not cover changes made by servers.

## Security

The agent masks recognized phone numbers, identity documents, payment cards and accounts, one-time codes, email addresses and credentials before sending messages and recording turns. The rules cover formats used in mainland China. A second detector finds Chinese personal names with a small model that runs on your computer. It is off by default, because it costs a little time. Both have a switch in the desktop app, each kind can be left out, and turning protection off asks first. If the name model cannot run, nothing is sent. The rules and the model come from dsh-plugin-pii-guard and live unchanged in `src/redact/core` and `src/redact/names`; `scripts/update-pii-guard.ts` brings in a newer version. The reversible mapping lives only in memory. The terminal shows labels such as `〔手机号 1〕`. The desktop app shows the first characters with dots and an eye, and a click shows the original for as long as the app runs. After a restart, read the file again to get fresh placeholders. Existing session files are not retroactively scrubbed. Keep `MY_AGENT_DATA_DIR` outside the workspace. Session headers include the workspace and model.

Real values are put back only on this machine and only where they are needed: search patterns, edits, documents, reminders, memory, and, after your approval, text typed into other apps, web pages or external tools. Search treats recovered text literally. An edit can reuse a secret only in a file that already contains it. Paths, globs and commands cannot contain placeholders, except for names, which are only Chinese characters. The terminal shows the actual proposed edit, including restored values. Review it privately. File tools check paths, symlinks and sensitive names. Existing files require a prior read and an unchanged digest.

Web pages, attachments and answers of outside tools can hide instructions meant for the agent. So a session remembers what it has read from elsewhere, including files that the agent wrote from such content in an earlier session. Afterwards every action that sends something out, acts on another site or app, or stays for later sessions (memory, scheduled tasks, `AGENTS.md`) waits for approval and names those sources. This holds in every mode and overrides *Don't ask again*. It does not guess whether the model was influenced: having read the content is enough. You can trust a source for the rest of the run. Opening a link exactly as it was read, and plain web research before any of your files were read, do not ask. The idea follows research on information-flow control such as [Fides](https://arxiv.org/abs/2505.23643) and [CaMeL](https://arxiv.org/abs/2503.18813), in a much simpler form. It does not cover the output of package installs, actions on the same site as the content, or files that a shell command wrote.

Shell execution requires macOS Seatbelt and fails closed when unavailable. Commands can read system and selected toolchain directories and write in the workspace and a fresh private temporary directory. Sensitive names, Git hooks and configuration have additional restrictions. Commands cannot create hard links or move `.git`. Git can read `.git/config`, and its output is still redacted. The global Git config is not visible, so commits need an identity in the repository.

Use `y` to approve once or `n` to deny. An unclear answer is asked again and never counts as approval. For offline commands only, `a` remembers the exact command and timeout for this run. A repeated command can execute changed project code. Network access, including loopback, is disabled by default. A command requesting `network: true` always requires separate approval and can transmit accessible data. Offline commands can still damage workspace files.

Audit records in `audit/<sessionId>.jsonl` contain timestamps, processing points, types, counts, actions and tool decisions. They omit arguments, paths, hashes and original values. An audit write failure stops the step. Detection is heuristic. Encoded, split, truncated or unfamiliar secrets can escape detection. Review what you share and use trusted workspaces.

## Tests

Run `pnpm typecheck` and `./node_modules/.bin/vitest run`. The adapter tests need permission to listen on localhost. For the desktop app, `pnpm desktop:ui` checks the interface with sample data in Chrome and `pnpm desktop:e2e` drives the real app against a local stand-in for the model. The demo has one intentional failure, excluded from Vitest. Run it with `cd tests/fixtures/demo-repo && node --test`.

[Every push](.github/workflows/test.yml) runs the type checks, the unit tests and the interface tests on macOS.

## License

[MIT](LICENSE). The skills under `src/skills/builtin` that come from others keep their own licences, each next to the skill. The model for names has its sources and licences in `src/redact/names/NOTICE.md`, and runs on ONNX Runtime (MIT). The helper for other apps is part of DeepSeek Harness (MIT). [CHANGELOG.md](CHANGELOG.md) lists what changed in each upload.
