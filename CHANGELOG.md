# Changelog

Newest first. Each entry is one upload.

## 1 January 2027

### Remember where text came from, and ask before it can do harm

**Permissions**

- A session remembers what it has read from elsewhere: web pages, outside tools, attachments, network commands and other apps (security/origins.ts).
- Afterwards, actions that send something out, act on another site or app, or stay for later sessions always ask, and the card names those sources. This holds in full auto too, and overrides "Don't ask again".
- Files that the agent wrote from such content keep their sources, so a later session still knows.
- "Allow and trust these sources" stops the questions about them for the rest of the run. A list above the input shows all sources and which are trusted.
- Links opened exactly as they were read, web research before any of your files were read, and package installs do not ask.

**Tests**

- New checks in which the model follows a hidden instruction completely: sending a file away, putting data into an address, acting on a remembered site, writing to memory and AGENTS.md, and across sessions and helpers.

## 31 December 2026, tenth upload

### Let the streaming check pass on slower machines

**Tests**

- The check that replies flow in evenly asked for more steps than a slow machine draws. It now asks for more steps than the reply arrives in, which is what it is meant to show.

## 31 December 2026, ninth upload

### Add switches for data protection, find personal names, and show originals behind an eye

**Privacy**

- The privacy page starts with switches: all protection, the rules, and personal names. Below are the twelve kinds the rules look for, each with its own switch, and the history of the session.
- Chinese personal names can be masked too. A small model finds them on this computer, in a thread of its own, and leaves famous people alone. It is off until switched on. If it cannot run, nothing is sent (redact/names.ts).
- A masked value in the conversation shows its first characters, dots and an eye. A click shows the original, another hides it. Passwords and codes show only dots. Originals stay in memory and are gone after a restart.
- Turning protection off, or leaving out passwords, asks first.
- Masked names can be used in file paths and commands.

**Settings**

- Pressing the text size buttons quickly no longer loses a step.

**Tests**

- New checks for every combination of the switches, names in paths and commands, who can see an original, and the name model in the packaged app.

## 31 December 2026, eighth upload

### Fill out the settings: text sizes, conversation habits, notifications and shortcuts

**Settings**

- Appearance: separate text sizes for the interface, replies, and code with the terminal, shown at once in a sample. Also wrapping long lines of code, a wider conversation and less motion. One button restores the defaults.
- Conversation: standing instructions that go with every conversation, side conversations and helpers included, with private values masked. Send with Return or ⌘ Return. Keep finished steps open or fold them.
- Notifications: separate switches for approvals and questions, finished tasks, and sound.
- Data: clear the sign-ins and history of the built-in browser.
- Shortcuts: a list of the keys that work.
- Ranges and defaults are in one place (lib/prefs.ts).

**Tests**

- New checks for sizes on every settings page at the largest setting, the terminal's text size, saving instructions when the window closes, and masking in them.

## 31 December 2026, seventh upload

### Give every dialog and card a close button

**Interface**

- The feedback, skill and connection dialogs and the reply box beside selected text have a close button (Close.tsx). Menus still close with their button or a click elsewhere.
- Plugins, reminders and the privacy log have a Back button that returns to the conversation.
- Closing a question or a plan stops the turn, so the agent does not carry on by guessing. Closing an approval denies it.
- The built-in browser makes way for every dialog. It used to cover some of them, with their buttons.
- Save and Cancel stay in view in long forms, and the feedback dialog is only as tall as its content.

**Tests**

- New checks that each of them closes, and that closing a question ends the turn without another request.

## 31 December 2026, sixth upload

### Smooth out replies, keep the progress card in place and add details to every plugin

**Interface**

- The progress card stays where it first appears. It used to sit below everything until the reply was finished, and moved with each update.
- Replies flow in at an even pace and new words fade in, instead of arriving in blocks (hooks/useStream.ts, lib/stream.ts).
- Half-written bold text, code, lists and tables no longer show their raw symbols first.
- The page glides down with the text. Scrolling up stops it at once (hooks/useFollow.ts).

**Side conversations**

- A long quote no longer pushes the panel out of the window, which hid the close button and half of the input.
- The panel can be dragged wider or narrower and remembers it. Double-click the edge to reset.

**Reading aloud**

- The player fits on one line. Stop is an icon now.

**Plugins**

- Every skill, connection and built-in ability has a Details button: when it is used, the full instructions, extra files, source and license, tools, where data goes and when you are asked first.
- Testing a connection lists its tools with their descriptions.

**Quotes**

- Triple-clicking the last paragraph of a conversation shows the bar again.

**Tests**

- New checks for all of the above, also run on a simulated slow machine. The tools named in the details are compared with the real ones.

## 31 December 2026, fifth upload

### Fix the selection bar and scrolling, found on a slower machine

**Quotes**

- Clicking the title bar puts the bar beside selected text away. It came back at once, because the text stays selected there.

**Interface**

- Scrolling up while a reply is being written is no longer undone when new text arrives in the same moment.

**Tests**

- The interface tests can imitate a slow machine: SLOW=6 pnpm desktop:ui. That is how both faults were reproduced.
- The demo helper that gets stopped works a little longer, so there is time to press the button.

## 31 December 2026, fourth upload

### Fix the queue, the terminal and specs after a second look

**Queued messages**

- Removing or editing a queued message after a stop no longer sends the others. Only "Send now" does.

**Terminal**

- A shell follows the window size again when you come back to its project.
- Showing earlier output again no longer types the terminal's own replies into the shell.
- A command on its way to a new shell is dropped if you switch to another project first, instead of landing there.

**Side conversations and helpers**

- Side conversations use the model and settings you just changed, not those of the last message.
- One that was cut off when the app quit shows as stopped, so you can go on asking.
- Deleting a session waits for its helpers, so nothing is written back afterwards. It also stops code you are running there.

**Quotes**

- The bar beside selected text follows it when the page scrolls, for example while the reply is still being written. It used to vanish.
- Quoted table cells and line breaks stay apart.
- Escape in a Chinese or Japanese input method no longer closes a half-written reply.

**Spec-driven development**

- A spec left over from an earlier version of a change is reported instead of being merged unseen.
- Tasks without a number are reported. Before, a change could be closed with them still open.

**Tests**

- New checks for each area except the input method. The interface tests can run a single case by name.

## 31 December 2026, third upload

### Add side conversations, quotes, runnable code, a terminal and queued messages

**Selected text**

- Selecting part of a reply shows a small bar: ask in a side conversation, quote or read aloud (SelectionBar.tsx).
- A quote can get a remark on the spot. It waits above the input and goes out with the message. Masked values stay masked in quotes (lib/quotes.ts).

**Side conversations**

- They start from what the main conversation knows, run beside it, even while it works, and add nothing to it (src/agent/branches.ts). They can read and search, not change anything.
- They have their own log, survive a restart and open in the panel on the right. An answer can be brought back as a quote (Branches.tsx).
- Approvals from the main conversation, helpers and side conversations are asked one at a time.

**Running code**

- Code blocks in Python, JavaScript and shell have a run button once the reply is complete. They run in the offline sandbox of the agent, and the result can be handed to it (RunCode.tsx, desktop/main/host.ts).

**Terminal**

- The user's own shell, one per project folder, below the conversation (desktop/main/terminal.ts). It uses node-pty and xterm.js, both MIT.
- It is drawn in an isolated view with its own messages. The main window can only paste into it. Control and invisible characters are removed, and nothing runs before the user presses Return.
- Commands from a reply can be put at the prompt, and selected output can be handed to the agent.

**Input**

- Attachments show as cards with their type, name and folder (FileChip.tsx).
- Cmd+Return lines up messages while the agent works. They can be edited or removed, and wait after a stop or an error.

**Tests**

- tests/unit/sides.test.ts, four new interface tests, and desktop/tests/terminal.mjs for the terminal, running code and side conversations in the real app.

## 31 December 2026, second upload

### Add drawing, spec-driven development, prompt improvement, reading aloud and a progress card

**Progress card**

- While the agent works, a card with one line of explanation and every step stays below the latest message (Conversation.tsx, src/tools/plan.ts).

**Drawing**

- A draw tool and skill for illustrations, posters, icons, diagrams and patterns, for models that cannot make images (src/tools/draw.ts, src/skills/builtin/draw).
- The agent writes SVG or a script with a small kit: gradients, light, shadows, texture, hills, organic shapes, wrapped text (desktop/main/studio-page.ts).
- Every draft is painted in a hidden page without network, files or permissions and stopped after 15 seconds. It is measured for text that runs off the canvas, overlaps, spills over its box, is too small or hard to read, and for empty areas and broken coordinates. Problems go back to the agent, up to three times, before the user is asked.
- Pictures are saved as PNG and SVG, shown in the conversation and enlarged with a click (Picture.tsx).

**OpenSpec**

- /openspec writes a proposal, requirements, design and tasks for review. Files are written only after approval (src/spec/openspec.ts, src/tools/spec.ts).
- Tasks are ticked as they are done. Finishing merges the requirements into openspec/specs and archives the change. The result passes the official validator in strict mode.

**Prompts**

- A button in the input and /improve rewrite a rough request. The original can be restored. Private values are masked before the text is sent, and a result that lost one is refused (src/agent/polish.ts).

**Reading aloud**

- Replies can be read with the system voices at 1, 1.25, 1.5, 1.75 or 2 times the speed. Changing the speed or pausing continues at the same word. Speed and voice are remembered (lib/speech.ts, Speech.tsx).

**Fixes**

- The title menu closes when the title bar or the browser beside it is clicked. The system used to take those clicks for moving the window.
- The conversation stays at the end when a picture finishes loading.

**Tests**

- tests/unit/draw.test.ts and tests/unit/spec.test.ts, five new interface tests, three for speech, and drawing, a spec and prompt improvement in the real app.

## 31 December 2026

### Add helpers that work side by side, with a graph of their branches

**Helpers**

- The agent can split a large task among up to four helpers that work at the same time and report back (src/agent/branches.ts). Each has at most 12 rounds. When those are used up it still has to hand in a report with what it found.
- Helpers can read, search and use skills. They cannot change files, run commands or operate apps. Outside connections still ask first.
- They share the placeholders of the main conversation, so masked data means the same thing everywhere and stays masked.
- Their logs are kept beside the session, go into the export and are moved to the trash with it.

**Interface**

- A graph in the conversation shows every branch leaving the main line, what it is doing, its steps, time and tokens, and where the reports come together (Branches.tsx, branches.css).
- A click on a branch opens everything it did in a panel on the right. A single branch can be stopped while the others go on.
- When several helpers need an approval, one question is shown at a time, with the name of the branch that asks.
- Helpers can be switched off on the plugins page.

**Permissions**

- "Do not ask again" no longer covers an action that hands over real personal data. That asks every time (src/security/approval.ts).

**Fixes**

- Pressing the mouse inside a form and letting go outside no longer closes the form (PluginsPage.tsx).

**Tests**

- tests/unit/branches.test.ts, a new interface test, and two helpers with one approval and one refusal in the real app.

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

