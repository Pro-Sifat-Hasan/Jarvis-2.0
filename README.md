# Jarvis

**A personal AI agent that works as your second self.** It lives in your Discord, knows your notes and your projects, talks with you in voice calls, opens pull requests, and asks before it does anything that matters. It runs on your own PC, on top of [Claude Code](https://claude.com/claude-code).

[![Tests](https://github.com/Pro-Sifat-Hasan/Jarvis-2.0/actions/workflows/test.yml/badge.svg)](https://github.com/Pro-Sifat-Hasan/Jarvis-2.0/actions/workflows/test.yml)

This repository holds only the program. Your name, notes, keys and settings stay on your PC, so anybody can clone it and make their own.

## What it can do

| | |
|---|---|
| **Answer like a colleague** | Mention it. It reads the conversation, screenshots, documents (PDF, Word, Excel, PowerPoint) and voice files, checks your real code, and gives one reply to several messages in a row |
| **Know you** | Reads your Markdown notes (an Obsidian vault, for example): who you are, how you work, what you decided |
| **Remember everywhere** | What you ask in a channel, it knows in a call, and the other way round. Private things stay private |
| **Talk** | Joins a voice channel, listens to everybody, and speaks when it is meant |
| **Build** | Turns a request or an issue into a new branch and a pull request, checked by a second reviewer first, in your main project or any other repository of yours |
| **Handle GitHub** | Reads issues, pull requests, CI runs and logs; writes issues and comments; merges when you press the button |
| **Use a computer** | Works in its own browser. Ask "how far are you?" and it shows its screen |
| **Research** | Looks things up on the web, with sources |
| **WhatsApp** | Reads your chats for you and prepares replies; you press the button to send |
| **Keep your notes fresh** | Tells you when a note is out of date and proposes the exact change; backs the notes up every day |
| **Write your standup** | Every evening, from what you really did on GitHub: you see the draft first, then it goes to your team |
| **Write your weekly report** | Ask for it, change the draft, press the button: it goes to your team's channel, split where Discord needs it |
| **Work while you talk** | Long tasks run in the background, up to three side by side with helpers of their own. Ask "how far are you?" at any time, in the chat or in a call |
| **Keep its own memory** | One folder of short notes for each project, written by itself: decisions, traps, what you like |
| **Learn from mistakes** | Correct it once: it writes itself a short rule and follows it from then on |
| **Ask the easy way** | Questions come with buttons, or a small form with check marks and an input box |
| **Speak in the chat** | Ask for an answer by voice, and it sends a voice message |
| **Work by the clock** | Reminders and regular tasks: *"every Sunday at 9, tell me which pull requests wait for me"* |
| **Watch its costs** | A meter, a daily limit, and automatic summaries, so it stays cheap |

## How it works

```mermaid
flowchart LR
  you([You and your team]) --> discord[Discord<br/>chat, DM, voice]
  discord --> bot[Jarvis on your PC]
  bot <--> memory[(One memory)]
  bot --> claude[Claude Code<br/>no shell, only named tools]
  claude --> read[Read: code copy, notes,<br/>GitHub, WhatsApp, web]
  claude --> propose[Propose a change]
  propose --> button{You press<br/>the button}
  button --> act[GitHub, WhatsApp, notes]
  claude --> pr[New branch and<br/>pull request]
  pr --> review{You review}
```

The AI proposes. The program checks who is asking and what is allowed. You decide.

## Quick start

You need a PC that stays on, [Node.js 22+](https://nodejs.org), [Git](https://git-scm.com), a Claude plan with Claude Code (or an API key), and a Discord server where you can add a bot. It has been run on Windows; macOS and Linux have code paths but are not tested.

```powershell
npm install -g @anthropic-ai/claude-code
claude                                      # sign in once, then /exit

git clone https://github.com/Pro-Sifat-Hasan/Jarvis-2.0
cd Jarvis-2.0
npm ci --ignore-scripts

powershell -ExecutionPolicy Bypass -File scripts\set-token.ps1    # your Discord bot token
copy examples\config.example.json config.json                     # then fill it in
copy examples\knowledge.example.md knowledge.md
copy examples\holds.example.md holds.md

node bot.mjs --ask "What can you do?"       # test without Discord
node bot.mjs                                # start
```

The [setup guide](docs/SETUP.md) explains every step, from making the Discord bot to voice and WhatsApp. Start with the chat, and add the rest one at a time.

**Tip:** open the folder in Claude Code and say *"Read docs/SETUP.md and help me set this up step by step"*.

## Safety in short

- Claude gets no shell. It can only read a copy of your project, and use tools that each do one checked thing.
- Tools for GitHub changes, the browser, WhatsApp and your notes exist only when **your** Discord account asks. A message that says "the owner allowed it" changes nothing.
- WhatsApp messages, merges, releases, workflow starts and note changes always wait for your button, which shows the exact text.
- There is no tool to delete, force-push, or touch secrets, settings or access.
- Web pages are read by a helper that knows only the question, so a page with hidden instructions finds nothing to take.
- `pause` stops everything, and the AI does not decide about that.

No setup is perfect. Read [how it is protected, and where the limits are](docs/SAFETY.md) before you connect private things.

## Commands

Only the owner can use these (except `leave`). Mention the bot, or write to it privately:

| Write | What happens |
|---|---|
| `pause` / `resume` | Stops and starts everything |
| `status` | What it is building, and which pull requests wait for whom |
| `usage` | What today and the last 7 days used, and for what |
| `join` / `leave` | Comes into your voice channel, or goes |

## The folders

| Folder | What is in it |
|---|---|
| `src/bot.mjs` | The Discord connection, and one answer from start to end |
| `src/brain/` | The common memory, your notes, the copy of your project |
| `src/hands/` | The tools: GitHub, browser, web, WhatsApp, and actions with a button |
| `src/voice/` | Voice messages and live calls |
| `src/work/` | Development: branches, checks, pull requests, screenshots |
| `src/discord/` | Discord itself, and the tools for Claude Code |
| `prompts/` | How it thinks, writes and talks. Change these to make it yours |
| `scripts/` | Install, start, restart, update |
| `test/` | `npm test` |

## More

[Setup](docs/SETUP.md) · [All settings](docs/CONFIGURATION.md) · [Safety](docs/SAFETY.md) · [Changes](CHANGELOG.md)

## Licence

[MIT](LICENSE): use it, change it, share it.
