# Settings

Everything is in `config.json` (start from `examples/config.example.json`). Restart the bot after a change. Use `/` in paths, not `\`.

| Setting | What it does |
|---|---|
| `botName`, `ownerId`, `ownerName`, `about` | Who the bot is, who you are, and one line about your team |
| `language` | The language of messages it sends on its own, for example `English` |
| `listenIn` | Channel IDs where it may step in without a mention. Empty = never. Every message there costs a little |
| `settle.text`, `settle.voice` | Seconds it waits for more before it answers (5 and 8). Also while somebody is typing |
| `reminders` | When it reminds people about open questions, in hours of the day. `"off": true` switches it off |
| `missed.days` | How far back it answers what was written while the PC was off (7; 0 = never) |
| `dataDir` | Where it keeps its files. Use another drive if C: is small |
| `voiceHint` | Names and words your team uses; helps speech recognition |
| `busyText` | What it says to others when the daily limit is reached |

## Model and costs

| Setting | What it does |
|---|---|
| `model` | `claude-sonnet-5-6` by default. Write the full name: a short name like `sonnet` can mean an older model in an older Claude Code |
| `effort` | How long it thinks: `low`, `medium` (default), `high` |
| `contextTokens` | When one long piece of work holds more than this, it is summarised and goes on (400,000; the least is 100,000, which is cheaper but too little for big work) |
| `memory.compactAt`, `memory.keepDays` | When the common memory is longer than this many characters, its older half is summarised (24,000). Lines older than 30 days go |
| `budget.dailyUsd` | The daily limit. At 80% you get a message. At 100% it answers only you and starts no development for others. 0 = no limit |

The dollars are what the API would charge. On a Claude plan you do not pay them; they show how much of your limits is used. Work that was stopped halfway is not counted.

## Project and development

| Setting | What it does |
|---|---|
| `project.repo` | The folder of your main project (a git repository) |
| `project.github` | Its name on GitHub, `owner/name`. Needed so that nothing is ever merged into its live branch |
| `project.liveBranch`, `project.nextBranch` | What is live, for example `origin/main`, and what is ready but not live |
| `project.show`, `project.hide` | What the bot may see of it, and what never |
| `project.notes` | Your team's notes: `branch`, `paths`, `index`, `hide` |
| `dev.baseBranch`, `dev.allowed`, `dev.checks`, `dev.format`, `dev.perDay` | Development, see [step 8](SETUP.md) |
| `dev.contextTokens` | How much it holds in mind while it develops (400,000). Too little, and big work goes round in circles |
| `dev.review` | `false` switches off the second look at every change |
| `dev.effort` | `high` by default: code is worth more thinking |
| `dev.ownerCanMerge` | Merging its own pull requests from the chat |
| `dev.otherRepos` | Work in your other repositories, only for you |
| `screens` | Screenshots of finished work |

## You

| Setting | What it does |
|---|---|
| `autonomy` | Actions that need no button: `issue_create`, `issue_comment`, `issue_edit`, `ci_rerun`. Only in private repositories |
| `vault.path`, `vault.index`, `vault.hide`, `vault.hideSections` | Your notes, and what is taken out of the copy |
| `vault.always` | Notes it always has in mind when you are alone with it |
| `vault.ownerOnly`, `vault.ownerOnlyIn` | Notes for you alone |
| `vault.backupAt` | Time of the daily backup, for example `21:00` |
| `standup.channel`, `name`, `draftAt`, `postAt`, `until`, `days`, `skipRepos` | Your daily standup, see [step 9](SETUP.md). Repositories in `skipRepos` are never mentioned |
| `weekly.channel`, `name`, `ends` | Your weekly report, see [step 9](SETUP.md). `ends`: last day of your week, `fri` by default |
| `computer.on`, `computer.show`, `computer.minutes`, `computer.chrome` | Its own browser: on or off, a visible window, the longest task (8), where Chrome is |
| `whatsapp.command`, `args`, `port`, `task` | The WhatsApp bridge |

## Voice calls

| Setting | What it does |
|---|---|
| `call.voice` | One of Google's voices. `Charon` (default), `Puck`, `Fenrir` and `Orus` are men's voices; `Kore`, `Aoede` and `Leda` women's |
| `voice.speakModel` | The speech model for voice messages in the chat; they use the voice of `call.voice` |
| `call.languages` | The languages your team speaks, such as `["bn-BD", "en-US"]` |
| `call.names` | A pattern for how speech recognition writes the bot's name, when it is not Jarvis |
| `call.keepMeetings`, `call.keepDays` | Keep written notes of calls (180 days). Ask your team first |
| `call.idleMinutes`, `call.minutesPerDay` | When it leaves (30), and its daily limit (180) |

## Your own rules

Files the updates never touch: `prompt.local.md` (rules for answers), `dev-rules.local.md` (for development), `team.local.md` (who is who), `screens.local.md`. Files in `prompts/` are shared; change them when you make your own version.
