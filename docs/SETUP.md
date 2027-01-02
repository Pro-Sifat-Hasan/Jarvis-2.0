# Setup

Steps 1 to 5 give you a working bot. Do the others later, one at a time.

## Step 1: Install Claude Code

```powershell
npm install -g @anthropic-ai/claude-code
claude
```

Sign in when it asks, then close it with `/exit`.

## Step 2: Create the Discord bot

1. Open the [Discord Developer Portal](https://discord.com/developers/applications), choose **New Application** and give it a name.
2. Open **Bot** and turn on **Message Content Intent**. Without it, messages look empty to the bot.
3. On the same page, choose **Reset Token** and copy the token. **It is a password: never send it to anyone or put it on GitHub.**

## Step 3: Download and save the token

```powershell
git clone https://github.com/Pro-Sifat-Hasan/Jarvis-2.0
cd Jarvis-2.0
npm ci --ignore-scripts
powershell -ExecutionPolicy Bypass -File scripts\set-token.ps1
```

Paste the token when it asks. The script checks it, saves it so only your Windows user can read it, and prints an **invite link**. Open the link and add the bot to your server.

## Step 4: Fill in your settings

```powershell
copy examples\config.example.json config.json
copy examples\knowledge.example.md knowledge.md
copy examples\holds.example.md holds.md
```

Open `config.json`:

Fill in at least `ownerId` (in Discord: Settings > Advanced > **Developer Mode** on, then right-click your name > **Copy User ID**), `ownerName`, `about`, and `project.repo` (remove the whole `project` part if you have none). [All settings](CONFIGURATION.md) are explained separately.

Use `/` in paths, not `\`. Then write a few facts in `knowledge.md`, and read `prompts/style.md` once: the rules there (short, human, always the respectful "apni" in Bangla) are easy to change. Put your own extra rules in `prompt.local.md` and `dev-rules.local.md`; updates never touch those files.

**Keep secrets out of git.** The bot sees files that are committed to your project, except `.env` files and what you list in `hide`. If a password was ever committed, remove and change it first.

## Step 5: Test and start

```powershell
node bot.mjs --ask "What can our product do?"
```

This prints an answer without using Discord. If it is good:

```powershell
node bot.mjs
```

Wait for `online`, then mention the bot in your server. Press Ctrl+C to stop.

## Step 6: Start it automatically

Open PowerShell **as Administrator** in the bot folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1
```

The bot now runs hidden and starts when you sign in. After you change `config.json` or the program, restart it:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\restart.ps1
```

Changes in `prompts/`, `knowledge.md`, `holds.md` and `builders.json` work at once.

### Several messages in a row

The bot gives one reply to everything a person writes in a row, text or voice:

- It waits a moment for more (a little longer after a voice message, and while the person is typing).
- When they add something while it is still thinking, it drops the unfinished answer and starts again with all of it. The added message needs no tag.
- After five additions or four minutes it answers anyway, and later messages get their own reply.
- Two people who ask at the same time each get their own reply.

### When the PC was off

The bot only works while your PC is on. When it starts again (or the internet comes back), it reads what was written meanwhile and answers what is still open:

- One reply per person and channel, also when they wrote several messages.
- It stays quiet when somebody else already answered or it is no longer needed.
- Work that a shutdown cut off starts again once.
- A `pause` you wrote meanwhile is obeyed first.

It looks back at most 7 days. Change that with `"missed": { "days": 7 }` in `config.json` (0 turns it off). To see what it would answer, without posting: `node bot.mjs --missed 24`.

To see who is online (used only for reminders), turn on **Presence Intent** in the Developer Portal. Without it, reminders use fixed times.

### Get the newest version

```powershell
powershell -ExecutionPolicy Bypass -File scripts\update.ps1
```

This keeps all your own settings.

## Step 7: Voice messages (optional)

Claude cannot listen to audio itself, so an online service writes down what was said first. Two of them have a free tier.

1. Make a key at [Google Gemini](https://aistudio.google.com/apikey) or [Groq](https://console.groq.com/keys). Google does not give the free tier to every account; the test below tells you.
2. Save it (it is checked first, and stays on your PC):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\set-voice-key.ps1
```

3. Test it with a recording: `node bot.mjs --voice-test "C:\path\voice.ogg"`

Put names and words your team uses in `voiceHint`; it helps a lot with mixed languages. **Good to know:** on the free tier Google may use the content to improve its products. For private talk, use a paid key.

Without a key, `scripts\install-voice.ps1` can do it on your own PC instead (needs Python and 2 GB). That is slower and often wrong in Bangla.

### Talking in a voice channel (optional)

The bot can join a call and talk with you live. It needs a **Gemini** key from the steps above; a Groq key cannot do this.

1. Give the bot the **Connect** and **Speak** permissions in Discord.
2. Join a voice channel yourself and write `@Jarvis join` in a text channel. Say its name and ask something.

It speaks only when somebody says its name, or when the person who called it goes on talking to it: one call by name is enough for a conversation. A quick check decides for every sentence whether it is meant for the bot or for a colleague. When you are alone with it, you need no name. It waits until nobody is talking, and stops when somebody talks over it; a short "hmm" does not stop it. For questions about your product it says that it is checking and looks in the code, which takes a little. Ask it to be quiet and it only comes back when you say its name; tell it to leave and it leaves.

**Development by voice.** With step 8 set up, the people in `builders.json` can also ask for a change in the call. It checks the code, says back what it will build, and starts only after the same person says yes. The result is a pull request like any other; it never merges or deploys from a call.

**The chat and the call are one.** Say "I tagged you in #general, what was it?" in a call, and it looks there. Ask in the chat what was said in a call, and it knows that too (with `keepMeetings`). You can also give it tasks for GitHub, the web or WhatsApp by voice: the result comes to your private chat, and what needs your button waits there.

**What it knows.** `knowledge.md` holds facts about your product. Put who is who in your team in `team.local.md` (it stays on your PC). Say "remember that ..." and it saves the fact in `learned.md` inside `dataDir`, for later calls and chats; only the owner and the people in `builders.json` can do that. Edit or delete lines there as you like.

Only the owner can call it in. **Anybody can send it away** with `@Jarvis leave`. It also leaves when everybody is gone.

**Tell your team:** while it is in the call, everything said there goes to Google, not only what is meant for the bot. It is written down with names so you can ask "what did we decide?" or "what did I miss?"; those notes go to Claude when somebody asks. No sound is kept, and the notes are gone when it leaves. Use a paid key for private talk.

**Remember past meetings (optional).** With `"keepMeetings": true` under `call`, it keeps the written notes and a short summary of every call, and answers questions like "what did we decide last week?" in a later call. It says so in the chat when it joins; ask your team first. Only somebody who was in a meeting can ask about it, and the owner about all of them. The notes are plain files in `meetings` inside `dataDir`, on your PC; delete a file and it is forgotten. After `keepDays` (180) they are deleted.

The voice, the languages and the limits are under `call` in [the settings](CONFIGURATION.md). How it talks is in `prompts/call.md`.

## Step 8: Development with pull requests (optional)

Do this only after the bot has answered well for some days.

1. Install the [GitHub CLI](https://cli.github.com) and [gitleaks](https://github.com/gitleaks/gitleaks), then sign in with `gh auth login`.
2. Make a separate copy of your project for the bot inside `dataDir`, and install its packages there:
   ```powershell
   git clone https://github.com/YOU/my-project D:/jarvis-data/dev-repo
   cd D:/jarvis-data/dev-repo
   npm ci --ignore-scripts
   ```
   **Never work in this folder yourself.** The bot resets it for every job.
3. Say what the bot may change and how to check it, in `config.json`:
   ```json
   "dev": {
     "baseBranch": "main",
     "allowed": ["src/", "docs/", "CHANGELOG.md"],
     "perDay": 5,
     "format": [
       { "when": "src/", "files": ".ts .tsx", "run": ["node", "node_modules/prettier/bin/prettier.cjs", "--write"] }
     ],
     "checks": [
       { "when": "src/", "in": ".", "run": ["node", "node_modules/typescript/bin/tsc", "--noEmit"] }
     ]
   }
   ```
   A folder ends with `/`. With `files`, the changed files of that kind are added to the command. Leave out `format` if you don't use Prettier. Use checks that only compile or lint, and let GitHub Actions run the tests, so new code is not executed on your PC.
4. Copy `examples/builders.example.json` to `builders.json` and add the Discord IDs of the people who may request development.
5. On GitHub, protect your main branch so that nothing is merged without your review.
6. Restart the bot and ask for something small, for example: `@Jarvis please change the button text on the login page to "Sign in"`.

The bot reacts with a thumbs-up and works quietly. When GitHub's tests are done, it posts one message with the link in the channel and sends you one private message.

### Your team's notes and decisions (optional)

If your project keeps notes in Markdown, the bot can use them: it then knows why things are as they are and what was already decided. Everybody on your server can ask it, so hide notes about security, passwords and money:

```json
"project": { "notes": { "branch": "origin/main", "paths": ["docs/notes"], "index": "README.md", "hide": ["security", "password", "pricing"] } }
```

### Merging from Discord (optional)

With `"ownerCanMerge": true` under `dev`, you can write `@Jarvis merge it`. Only the owner can. It merges only its own pull requests, only into `baseBranch`, only when every GitHub test passed, and never when `baseBranch` is also your live branch. It can never deploy.

### Screenshots of finished work (optional, for web projects)

The bot can send a picture of the changed page with its "it is ready" message. It opens the page on your PC with made-up data: no login, no keys, no real customers. Claude checks the picture first, and when it is not good, none is sent. A change that touches server code gets no picture.

Install `puppeteer` in your web project, then add to `config.json`:

```json
"screens": {
  "in": "frontend",
  "start": ["node", "node_modules/next/dist/bin/next", "dev", "-H", "localhost", "-p", "{PORT}"],
  "base": "http://localhost:{PORT}",
  "dataPath": "/api/"
}
```

If your pages need a signed-in user, describe it in `screens.local.md`, and put the answers every page needs in `screens.local.mjs` (`export const mocks = [{ path: '/api/me', body: { name: 'Demo' } }]`).

### Your other repositories (optional)

With `"otherRepos": true` under `dev`, **you** can also ask for work in any other repository you can write to: *"fix issue 12 in me/website"*. It makes its own copy of that repository in `repos` inside `dataDir`, works on a new branch and opens a pull request that closes the issue. No checks run on your PC for these; they run in that repository's CI.

## Step 9: Make it your second self (optional)

These tools work only for you, the owner. [Read how they are protected](SAFETY.md) first.

### Your notes

The bot can also read a folder of Markdown notes, such as an Obsidian vault. It works on a copy and never changes your notes:

```json
"vault": { "path": "D:/My Vault", "index": "Start Here.md", "hide": ["^Archive/"], "ownerOnly": ["^Private/"], "hideSections": ["security"] }
```

`index` is the note that says where things are. Files and sections you hide, and text that looks like a key, password or card number, are taken out of the copy. For everything else only a rule in the prompt keeps it private, so hide what nobody on the server may ever learn.

Notes that match `ownerOnly` are for you alone. The bot gets them only while it answers you in your own DM; in every other channel, in calls and in builds they are not loaded at all.

With `"ownerOnlyIn": "everywhere"` the bot knows them in every text channel too, and says a detail there only when you ask for it yourself. That is a rule, not a lock: a clever question might still get something out. Leave it out if that is too risky.

Put the notes that say who you are and how you work in `"always": ["About Me.md", "Working Style.md"]`. When you write to the bot privately, it always has them in mind.

**Changing notes.** When the bot sees that a note is out of date, or you tell it something new, it proposes the exact change with a button. Press **Do it** and the note is changed, committed and pushed.

**Backup.** Keep the notes folder in a **private** git repository and set `"backupAt": "21:00"`: whatever you changed yourself is committed and pushed every day at that time, or as soon as the PC is on again. A secret scan runs first (needs gitleaks).

### GitHub

Sign in once with `gh auth login`. Then ask for anything: *"which pull requests are open?"*, *"why did the last CI run fail?"*, *"write an issue for this bug"*. Changes wait for your button. Put the kinds that may run without it in `"autonomy": ["issue_create", "issue_comment", "issue_edit", "ci_rerun"]`.

### Its own computer

It needs Google Chrome. Ask *"open example.com and check the sign-up page on a small screen"* While it works, ask *"how far are you?"* and it sends one picture of its screen. (Discord has no screen sharing for bots.) Set `"computer": { "show": true }` to see the window on your PC, or `"on": false` to switch it off.

### Your daily standup

Put this in `config.json`, with the id of your team's standup channel:

```json
"standup": { "channel": "CHANNEL_ID", "draftAt": "18:00", "postAt": "18:30", "until": "22:00", "days": ["mon", "tue", "wed", "thu", "fri"], "skipRepos": ["me/private-notes"] }
```

At `draftAt` you get the draft privately, made from your commits, pull requests and calls of the day. Tell it what to add or change, or press *Post now* or *Skip today*. At `postAt` exactly that text goes to the channel. When the PC was off, it does this as soon as it is on again, until `until`. With no work found it asks you and posts nothing. `node bot.mjs --standup` shows what it would write.

### Your weekly report

```json
"weekly": { "channel": "CHANNEL_ID", "ends": "fri" }
```

Tell it *"make my weekly report"*. It reads your work on GitHub, your daily standups and your last reports of the week, and shows you the draft privately. Say what to change as often as you like, then press *Post now*. A long report goes out as several messages, cut between sections. A report it posted can still be changed the same way. `ends` is the last day of your week. `node bot.mjs --weekly` shows what it would write.

### Reminders and regular tasks

Tell it privately: *"every Sunday at 9:00 tell me which pull requests wait for my review"* or *"remind me tomorrow at 17:00 to call Ann"*. You press the button once, and the results come to your private chat. Such a task can look things up, but any change it proposes still waits for your button.

### WhatsApp

Install a local WhatsApp bridge that speaks MCP, such as [whatsapp-mcp](https://github.com/erwinvaneijk/whatsapp-mcp), and link it with your phone. Then:

```json
"whatsapp": { "command": "C:/path/whatsapp-mcp.exe", "args": ["serve"], "port": 8765, "task": "name of the Windows task that runs the bridge" }
```

`port` and `task` are optional; with them the bot sees when the bridge is off and starts it. Ask in your private chat: *"what is new on WhatsApp?"*, *"answer Ann that I come at five"*. Nothing is sent without your button.

## Step 10: Let Claude Code use Discord (optional)

With this you can tell Claude Code on your PC things like *"read the support channel and summarise it"* or *"send this file to the team"*.

```powershell
claude mcp add discord --scope user -- node "D:/path/to/Jarvis-2.0/server.mjs"
```

It uses the same bot token. To list server members, also turn on **Server Members Intent** in the Developer Portal. Read a message before you let Claude send it.

## If something does not work

Look in `bot.log` first.

| Problem | What to do |
|---|---|
| The bot is offline | Run `node bot.mjs` and read the message |
| `Discord refused the bot` | Turn on Message Content Intent, or run `scripts\set-token.ps1` with a new token |
| `Claude Code not found` | Do step 1 again |
| `timed out` | Try a simpler question |
| Answers are wrong or too general | Add facts to `knowledge.md`, and check `project.repo` and `liveBranch` |
| The owner gets no private messages | Check `ownerId`, and allow messages from server members in Discord |
| It cannot hear voice messages | Run step 7 again |
| `The bot is already running` | Run `scripts\restart.ps1`; stopping only the Windows task can leave the old copy running |
| `WhatsApp bridge is off` | Start the bridge, and set `whatsapp.task` so the bot can do it |
| It says its limit is reached | Write `usage` to see for what, and raise `budget.dailyUsd` |
| You think the token leaked | Reset it in the Developer Portal at once, then run `scripts\set-token.ps1` |
