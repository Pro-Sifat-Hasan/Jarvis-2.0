# Changes

## 2.4.0 (2 January 2027)

**New**
- The weekly report: a draft from the whole week in the format of your earlier reports, changed as often as you like, then posted in as many messages as it needs.

**Fixed**
- It can read the server's channels from your private chat, with whole messages.
- A busy week or day on GitHub is read completely, not only the last 60 commits.

## 2.3.0 (31 December 2026)

**New**
- Questions with buttons, and forms with choices, check marks and an input box. You can always write something else.
- Everything that waits for you has a colour, a clear button and "Change…": say what should be different, and it asks again with the new text.
- Buttons where you need them: approve a request, stop a task, try failed work again or in parts, open or change a pull request, change the standup.
- It learns from its mistakes: when it is corrected, it writes itself a short rule and follows it from then on.
- Writes more like a person.

**Changed**
- It holds 400,000 tokens in mind before it summarises a long piece of work (`contextTokens`, `dev.contextTokens`), so big work does not go round in circles.

## 2.2.0 (31 December 2026)

**New**
- Long tasks run in the background, up to three at once, while the chat and calls go on. They can send out read-only helpers.
- It always knows what it is doing: every answer and call gets the real state of its work from the program.
- Its own memory: a folder of notes for each project.
- Voice messages in the chat when you ask for them.
- A second reviewer looks at every change before the pull request.

**Fixed**
- Big development failed with "Autocompact is thrashing": it has more room now, lets helpers read, goes on where it was cut off, and builds a too big request in parts.
- It said that running work was not started, and in a call that work was sent for review when it had only begun.

## 2.1.0 (31 December 2026)

- The daily standup, written from the owner's work on GitHub: a private draft first, then in the team's channel.
- Reminders and regular tasks, added with a button.
- Reads PDF, Word, Excel and PowerPoint files, and sound files as well as voice messages.
- No more live pictures of the browser in the chat. Ask how far it is and it shows one; at the end only one that matters.
- MIT licence.

## 2.0.0 (31 December 2026)

From a Discord teammate to a personal agent.

**New**
- One memory for channels, private chat and voice calls, with who may know what decided in code. It summarises itself.
- Tools for the owner: GitHub, web research, its own browser with a live view in the chat, WhatsApp, and tasks by voice.
- Actions with a button: the owner sees the exact text and decides.
- Development in all repositories of the owner, one branch and pull request for each task or issue.
- Proposes changes to notes that are out of date, and backs the notes up every day.
- A meter (`usage`), a daily limit, and automatic compaction of long work.

**Changed**
- Claude Sonnet 5.6 for everything, with less thinking where little is needed.
- A man's voice in calls by default.
- Waits a little longer for the rest of a thought before it answers.
- The files are in folders. `prompts/`, `examples/` and `scripts/` are new; your own files stay where they are. If you changed `style.md` or `prompt.md`, your changes belong in `prompts/style.md` and `prompts/chat.md` now.

**Fixed**
- The team's notes could be missing in a project with many of them.

**When you update from 1.x:** run `npm ci --ignore-scripts`, then `scripts\restart.ps1`. The old `update.ps1` ends with an error this one time, because the scripts moved.
