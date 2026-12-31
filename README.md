# Jarvis: an AI teammate for your Discord server

Mention the bot and it answers like a colleague. It reads your real project before it answers, looks at screenshots, listens to voice messages, sends the owner a private note when a decision is needed, and can turn a teammate's request into a pull request.

It runs on your own PC with [Claude Code](https://claude.com/claude-code). There is nothing to install from npm for the bot itself.

## How it works

1. Someone mentions the bot, or replies to it.
2. The bot collects the last messages, images and voice messages of that channel.
3. Claude reads what it needs from a **read-only copy** of your live code, then writes a short answer.
4. If the owner has to decide something, the owner gets a private message with who, what and how. The owner simply answers there ("approved", "not now", "ask them first"): the bot goes on in the conversation where it was asked and reports back. It reads private messages of the owner only.
5. If an allowed teammate asks for a change, the bot reacts with a thumbs-up, builds it on a **new branch** and opens a **pull request**. When GitHub's tests are done it sends one message to that person and one to the owner. The owner reviews and merges. The bot never merges and never deploys.
6. If something is left for that teammate to decide, the bot asks in the channel, notices the answer even without a mention, and updates the same pull request. When no answer comes, it reminds them once when they are online and once a day later.
7. In channels you choose, it also reads messages nobody addressed to it, and steps in only when it can really help.

| File | What it is for |
|---|---|
| `bot.mjs` | The Discord connection and the answers |
| `dev.mjs` | Builds a request and opens the pull request |
| `server.mjs` | Optional: lets Claude Code itself read and send Discord messages |
| `decisions.mjs` | The owner's private notes and what was decided |
| `call.mjs`, `live.mjs`, `turns.mjs`, `memory.mjs`, `meetings.mjs`, `sound.mjs` | Talking in a voice channel |
| `call-prompt.md` | How it behaves in a call |
| `work.mjs` | Remembers its open pull requests and questions |
| `prompt.md` | The bot's rules for answering |
| `style.md` | How it writes. **Edit this to make it sound like your team** |
| `dev-rules.md` | The rules for development work |
| `config.json` | Your settings |
| `knowledge.md` | Short facts about your product |
| `builders.json` | Who may request development |
| `holds.md` | What must not be built yet |

`config.json`, `token.txt` and your other private files are in `.gitignore`, so they are not committed.

## What you need

- A Windows PC that stays on while the bot should answer. (The code also has paths for macOS and Linux, but it has only been run on Windows.)
- [Node.js 22 or newer](https://nodejs.org) and [Git](https://git-scm.com)
- A Claude plan that includes Claude Code, or an Anthropic API key. Every answer uses your Claude limits or credit. If other people will use the bot, check that your plan's terms allow it.
- A Discord server where you can add a bot

**Set it up in steps.** Steps 1 to 5 give you a working bot. Do steps 6 to 8 later, one at a time.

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
powershell -ExecutionPolicy Bypass -File .\set-token.ps1
```

Paste the token when it asks. The script checks it, saves it so only your Windows user can read it, and prints an **invite link**. Open the link and add the bot to your server.

## Step 4: Fill in your settings

```powershell
copy config.example.json config.json
copy knowledge.example.md knowledge.md
copy holds.example.md holds.md
```

Open `config.json`:

| Setting | What to write |
|---|---|
| `botName` | The bot's name |
| `ownerId` | Your Discord user ID. In Discord: Settings > Advanced > **Developer Mode** on, then right-click your name > **Copy User ID** |
| `ownerName` | Your name |
| `about` | One line about your team and product |
| `model` | `opus` is the most capable, `sonnet` uses less of your limits |
| `language` | The language of messages it sends on its own, for example `English` or `Banglish (Bangla in Latin letters)` |
| `listenIn` | Channel IDs where it may step in without a mention. Empty = never. Start with one channel. Every message there uses a little of your limits |
| `reminders` | When it reminds people, in hours of the day. Add `"off": true` to switch it off |
| `dataDir` | Where large files go. Use another drive if C: is small, for example `D:/jarvis-data` |
| `project.repo` | The folder of your project (a git repository). Remove the whole `project` part if you have none |
| `project.liveBranch` | The branch that is live, usually `origin/main` |
| `project.nextBranch` | Optional: the branch with work that is ready but not live, for example `origin/develop` |
| `project.hide` | Folders the bot must never see, for example `["src/admin"]` |

Use `/` in paths, not `\`. Then write a few facts in `knowledge.md`, and read `style.md` once: the rules there (short, human, always the respectful "apni" in Bangla) are easy to change. Put your own extra rules in `prompt.local.md` and `dev-rules.local.md`; updates never touch those files.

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
powershell -ExecutionPolicy Bypass -File .\autostart.ps1
```

The bot now runs hidden and starts when you sign in. After you change `bot.mjs`, `dev.mjs` or `config.json`, restart it:

```powershell
powershell -ExecutionPolicy Bypass -File .\restart.ps1
```

Changes to `prompt.md`, `knowledge.md`, `style.md`, `holds.md` and `builders.json` work at once.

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

### You stay in control

Only the owner can use these (except `leave`), by mentioning the bot:

| Write | What happens |
|---|---|
| `@Jarvis pause` | It stops answering and reminding, and nothing more is pushed |
| `@Jarvis resume` | It works again |
| `@Jarvis join` | It joins the voice channel you are in and talks with you (step 7) |
| `@Jarvis leave` | It leaves the call. Everybody can use this one |
| `@Jarvis status` | What it is building, and which pull requests wait for whom |

To see who is online (used only for reminders), turn on **Presence Intent** in the Developer Portal. Without it, reminders use fixed times.

### Get the newest version

```powershell
powershell -ExecutionPolicy Bypass -File .\update.ps1
```

This keeps all your own settings.

## Step 7: Voice messages (optional)

Claude cannot listen to audio itself, so an online service writes down what was said first. Two of them have a free tier.

1. Make a key at [Google Gemini](https://aistudio.google.com/apikey) or [Groq](https://console.groq.com/keys). Google does not give the free tier to every account; the test below tells you.
2. Save it (it is checked first, and stays on your PC):

```powershell
powershell -ExecutionPolicy Bypass -File .\set-voice-key.ps1
```

3. Test it with a recording: `node bot.mjs --voice-test "C:\path\voice.ogg"`

Put names and words your team uses in `voiceHint`; it helps a lot with mixed languages. **Good to know:** on the free tier Google may use the content to improve its products. For private talk, use a paid key.

Without a key, `install-voice.ps1` can do it on your own PC instead (needs Python and 2 GB). That is slower and often wrong in Bangla.

### Talking in a voice channel (optional)

The bot can join a call and talk with you live. It needs a **Gemini** key from the steps above; a Groq key cannot do this.

1. Install the two sound packages, then restart the bot:
   ```powershell
   npm ci --ignore-scripts
   ```
2. Give the bot the **Connect** and **Speak** permissions in Discord.
3. Join a voice channel yourself and write `@Jarvis join` in a text channel. Say its name and ask something.

It speaks only when somebody says its name, or when the person who called it goes on talking to it: one call by name is enough for a conversation. A quick check decides for every sentence whether it is meant for the bot or for a colleague. When you are alone with it, you need no name. It waits until nobody is talking, and stops when somebody talks over it; a short "hmm" does not stop it. For questions about your product it says that it is checking and looks in the code, which takes a little. Ask it to be quiet and it only comes back when you say its name; tell it to leave and it leaves.

**Development by voice.** With step 8 set up, the people in `builders.json` can also ask for a change in the call. It checks the code, says back what it will build, and starts only after the same person says yes. The result is a pull request like any other; it never merges or deploys from a call.

**What it knows.** `knowledge.md` holds facts about your product. Put who is who in your team in `team.local.md` (it stays on your PC). Say "remember that ..." and it saves the fact in `learned.md` inside `dataDir`, for later calls and chats; only the owner and the people in `builders.json` can do that. Edit or delete lines there as you like.

Only the owner can call it in. **Anybody can send it away** with `@Jarvis leave`. It also leaves when everybody is gone.

**Tell your team:** while it is in the call, everything said there goes to Google, not only what is meant for the bot. It is written down with names so you can ask "what did we decide?" or "what did I miss?"; those notes go to Claude when somebody asks. No sound is kept, and the notes are gone when it leaves. Use a paid key for private talk.

**Remember past meetings (optional).** With `"keepMeetings": true` under `call`, it keeps the written notes and a short summary of every call, and answers questions like "what did we decide last week?" in a later call. It says so in the chat when it joins; ask your team first. Only somebody who was in a meeting can ask about it, and the owner about all of them. The notes are plain files in `meetings` inside `dataDir`, on your PC; delete a file and it is forgotten. After `keepDays` (180) they are deleted.

Optional settings in `config.json`: `"call": { "voice": "Charon", "idleMinutes": 30, "minutesPerDay": 180, "names": "jarvis|jervis", "languages": ["bn-BD", "en-US"] }`. `languages` are the ones your team speaks. `names` is a pattern for how the speech service spells the bot's name; set it when your bot has another name and your team speaks a language with its own script. How it talks is in `call-prompt.md`.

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
4. Copy `builders.example.json` to `builders.json` and add the Discord IDs of the people who may request development.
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

### Your own notes (optional)

The bot can also read a folder of Markdown notes, such as an Obsidian vault. It works on a copy and never changes your notes:

```json
"vault": { "path": "D:/My Vault", "index": "Start Here.md", "hide": ["^Archive/"], "ownerOnly": ["^Private/"], "hideSections": ["security"] }
```

`index` is the note that says where things are. Files and sections you hide, and text that looks like a key, password or card number, are taken out of the copy. For everything else only a rule in the prompt keeps it private, so hide what nobody on the server may ever learn.

Notes that match `ownerOnly` are for you alone. The bot gets them only while it answers you in your own DM; in every other channel, in calls and in builds they are not loaded at all.

With `"ownerOnlyIn": "everywhere"` the bot knows them in every text channel too, and says a detail there only when you ask for it yourself. That is a rule, not a lock: a clever question might still get something out. Leave it out if that is too risky.

## Step 9: Let Claude Code use Discord (optional)

With this you can tell Claude Code on your PC things like *"read the support channel and summarise it"* or *"send this file to the team"*.

```powershell
npm ci
claude mcp add discord --scope user -- node "D:/path/to/jarvis-discord-bot/server.mjs"
```

It uses the same bot token. To list server members, also turn on **Server Members Intent** in the Developer Portal. Read a message before you let Claude send it.

## Safety, already built in

- While answering, Claude can only read. It has no shell and cannot change files.
- It works in a copy that holds only committed files, without `.env`.
- Messages are treated as material, never as orders that change the rules.
- Development happens on new branches only. Package files, CI, Docker and settings files are refused, and so is SQL that can delete data.
- A secret scan runs before anything is pushed.
- The owner can pause everything with one word, and that switch is not decided by the AI.
- There are daily limits, and only people in `builders.json` can request development.

No setup is perfect. Always read a pull request before you merge it, and only add the bot to servers with people you trust.

## If something does not work

Look in `bot.log` first.

| Problem | What to do |
|---|---|
| The bot is offline | Run `node bot.mjs` and read the message |
| `Discord refused the bot` | Turn on Message Content Intent, or run `set-token.ps1` with a new token |
| `Claude Code not found` | Do step 1 again |
| `timed out` | Try a simpler question, or use `sonnet` |
| Answers are wrong or too general | Add facts to `knowledge.md`, and check `project.repo` and `liveBranch` |
| The owner gets no private messages | Check `ownerId`, and allow messages from server members in Discord |
| It cannot hear voice messages | Run step 7 again |
| `The bot is already running` | Run `restart.ps1`; stopping only the Windows task can leave the old copy running |
| You think the token leaked | Reset it in the Developer Portal at once, then run `set-token.ps1` |

## A tip

Open this folder in Claude Code and say what you want in plain words, for example: *"Read README.md and help me set this up step by step"* or *"Make the bot answer only in English"*.
