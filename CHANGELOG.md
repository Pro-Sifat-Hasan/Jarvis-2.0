# Changes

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
