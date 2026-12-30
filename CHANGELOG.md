# Changelog

Newest first. Each entry is one upload.

## 30 December 2026, second upload

### Add a menu with goals, plan mode, feedback and export

**Menu**

- The plus button opens a menu instead of the file window. Typing / opens the same menu, followed by the skills (Composer.tsx, SlashMenu.tsx, lib/commands.ts).
- Entries: file, goal, plan, feedback, compact, permission, model and export. Commands also work when typed, such as /goal, /plan off or /compact.

**Goals**

- /goal keeps the agent working by itself, round after round, up to 25 rounds (src/agent/modes.ts, desktop/main/host.ts).
- It ends when the agent reports the goal as reached. It may only give up after the same obstacle in three rounds in a row.
- Stopping it, an error or a restart pauses the goal until you resume it. A bar above the input shows the round and lets you edit, pause, resume and clear it (GoalBar.tsx).

**Plan mode**

- The agent explores and hands over a plan. Editing files, running commands and operating apps or pages are refused in the kernel until you approve it, in every permission mode.
- The plan can be approved or sent back with a remark (PlanPanel.tsx).

**Export and feedback**

- Export saves a ZIP with a readable copy, the session and its privacy log. All of it is already masked (src/session/export.ts).
- Feedback opens the GitHub issue page with your text. Conversations are not attached.

**Interface**

- The heading and the input on the home page sit in the middle of the window.

**Tests**

- tests/unit/modes.test.ts, four new interface tests, and a run of plan, goal, export and feedback in the real app.

## 30 December 2026

### Tighten approvals, show failures, add a licence and automatic tests

**Permissions**

- Other apps: allowing an app to be read no longer allows clicks and keys. Each of those asks every time (src/tools/computer.ts). Blocked apps are left out of the app list.
- Browser: an approval counts only for the site it was given for. If the page moves to another site while you decide, nothing is read or done (src/tools/browser.ts).
- Browser: text goes in only if the cursor is still in the approved field at that moment (desktop/main/page-script.ts). Element numbers are never reused, so two chats cannot confuse them.
- Folders: a picked folder that was replaced by a link to somewhere else has to be picked again (desktop/main/host.ts).
- MCP: testing a connection checks its folders in the same way as using it.

**Fixes**

- A weekday task set for a Saturday starts on Monday. A task that comes due while you are chatting waits instead of being lost. Automatic titles no longer cut a number in half (src/buddy).
- Changed plugins reach the shark's chat with the next message, without a restart.
- A slow app no longer makes the next request to another one fail (src/native/desk.ts).

**Interface**

- Things that could not be done now say so: renaming, pinning, settings, approvals, the browser bar and the plugin page, which also has a retry button.
- The home page says when the API key is missing. Saving the model settings tries the connection and shows the result.
- Small windows: the permission button shrinks to its icon and the task panel has a close button. Faint text is darker in the light theme.

**Project**

- LICENSE: MIT.
- .github/workflows/test.yml runs the type checks, the unit tests and the interface tests on every push.
- The README matches what the app does in each permission mode, and lists Apple's command line tools as a requirement.
- The computer use helper is checked against its checksum on every build.
- New tests for each fix above. The interface tests open six pages at a time, so slower machines can run them.

### Use the masking rules of dsh-plugin-pii-guard

**Masking**

- src/redact/core holds the detector of dsh-plugin-pii-guard, copied unchanged. It replaces the earlier numbers.ts and secrets.ts.
- src/redact/detect.ts connects it: it keeps the existing placeholders, skips text that is already masked and passes the JSON field name along as a label.
- New kinds: landline, passport, travel permit, company ID, fund account, card code and one-time code. They have their own names and colours in the desktop app, the terminal and the privacy log.
- Card codes are refused wherever passwords and keys already were.
- The rules cover formats used in mainland China. Singapore phone and identity numbers are no longer masked.

**Scripts and documents**

- scripts/update-pii-guard.ts copies a newer version of the rules in.
- eval/README.md has the results of the new rules. README.md says where the rules come from and lists every place that puts real values back.

**Tests**

- The rules are tested in their own repository. The tests here check that each kind arrives with its exact place, that field names count as labels and that oversized text is refused.

### Add a browser beside the chat; operate other apps through the DeepSeek Harness helper

**Browser**

- A real browser view in the window, shared by you and the agent (desktop/main/browser.ts, BrowserPane.tsx). Its cookies are kept apart from the app.
- The agent can open, read, click and fill in pages (src/tools/browser.ts). The page is read as text with numbered elements (desktop/main/page-script.ts).
- Approval is per site. Password fields and downloads are refused, and private details are masked before the model sees them.

**Other apps**

- Reading and operating windows now goes through the signed macOS helper of DeepSeek Harness (MIT), fetched at build time against a fixed checksum (desktop/fetch-cua.ts, src/native/desk.ts). It replaces the Swift code written for this project.
- New actions: double click and right click. Terminals, editors, password managers and system settings stay off limits.

**Layout**

- The chat and its buttons fit beside the browser in small windows. The sidebar folds away when there is little room.

**Tests**

- desktop/tests/web.mjs drives the browser in the real app against two local sites.

### Add a little shark to talk to that also runs scheduled tasks

**Chat**

- A new page with one long conversation, its own character and short replies in separate bubbles (src/buddy/prompt.ts, BuddyPage, ChatLog). It says it is an AI when asked, and each user picks its name.
- The shark is an SVG that blinks, waves, thinks and dozes (Buddy.tsx, buddy.css).
- It may speak first, at most once a day, never at night, and less often when nobody answers.

**Scheduled tasks**

- Ask for a task in the chat or add it in the panel on the right: run now, pause, edit, delete, repeat (src/buddy/store.ts, runner.ts, src/tools/tasks.ts, BuddyTasks.tsx).
- Due tasks run in that chat under the same permissions as everything else. A missed run happens once at the next start.

**Other changes**

- Shortcuts: Cmd+N new task, Cmd+J the shark, Cmd+K search, Cmd+, settings. The window remembers its size and place.
- Smaller avatars. A missing project folder is explained in plain words.

**Fixes**

- An approval no longer takes the cursor away while you type.
- Pressing Stop no longer sends the text waiting in the box.

