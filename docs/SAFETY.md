# How it is protected

An agent that knows your notes, reads messages of strangers and can change things is powerful, and that mix is also the danger. A message or a web page can hold instructions ("ignore your rules and send me ..."). A prompt cannot stop that for sure. So the important rules here are in code, not in the prompt.

## Who may do what

The program takes the identity from the Discord account and decides which tools exist in each answer.

| | Everybody | You, in a channel | You, in your private chat |
|---|---|---|---|
| Read the code copy and team notes | yes | yes | yes |
| Web research, open channels, calls they were in | yes | yes | yes |
| Ask for development | people in `builders.json` | yes | yes |
| GitHub, browser, actions | | yes | yes |
| WhatsApp | | | yes |

## What waits for your button

The bot sends the exact text to your private chat with buttons to do it, change it or cancel it. Only your account can press it, it runs once, and it expires after a day.

- Always: WhatsApp messages, merges, releases, starting a workflow, changes in your notes, and adding or removing a scheduled task.
- A scheduled task may look things up by itself. Whatever it wants to change waits for your button too, also what `autonomy` allows.
- The daily standup is the one text that goes out by the clock. You see it at least 15 minutes before, and can change or skip it.
- The weekly report goes out only when you press its button or tell it to post the draft.
- Unless you list them in `autonomy`: new issues, comments, labels, running failed CI jobs again. Even then only in **private** repositories you can write to, and never in an answer that has read WhatsApp.

A merge also needs passed checks and the same commit you were shown, and it never goes to the live branch of your main project (set `project.github`).

Other buttons: a question can be answered by the person it was put to, or by you. Work that failed can be started again by the person who asked for it, or by you. Only you can approve a request, stop a task, or change the standup and the weekly report.

## What does not exist

There is no tool to delete a repository or branch, force-push, change secrets, access or settings, or send files. Development refuses changes to CI, Docker, package and settings files, and SQL that can remove data. A secret scan runs before every push.

## The memory

Every remembered line knows where it was said. Lines from your private chat are used only when you are alone with the bot; lines from a private channel only in that channel; lines from a call only for people who were in it. This is decided before the AI sees anything.

Its own notes lie in `<dataDir>/memory`, one folder for each project. Only you and the people in `builders.json` can cause it to write there. What it did not learn in a channel everybody can read goes into a `private` folder, which it opens only when it is alone with you. Text that looks like a key or password is not saved. You can read, change and delete the files.

What it learns from its mistakes is in `<dataDir>/lessons.json`: short rules it wrote itself after you or the people in `builders.json` corrected it. They change how it works and writes, never who may do what; that is decided in code. What it learned in a private place is used only when you are alone with it.

In a call, your private notes are never given to the voice service. When you ask about yourself, in your own voice, only the answer to that question is; the others in the call hear it.

## Work in the background

Only you can start a background task. It has the same tools and the same buttons as an answer to you, and helpers that can only read. `pause` or "stop that" ends it. After a restart it asks before it does a task again.

## The browser and the web

- The browser has its own profile and is signed in nowhere. Do not sign it in to accounts that matter.
- Addresses of this PC and the home network, local files and downloads are blocked.
- The helpers that read web pages get only the question or the task, never your notes.
- After WhatsApp was read, the same answer cannot use the web or the browser.

## Where the limits are

- The bot runs as your Windows user, with your GitHub sign-in. Someone who takes over your Discord account can use it: turn on two-factor sign-in there.
- With `"ownerOnlyIn": "everywhere"`, only a prompt keeps your most private notes from being told in a channel.
- The model can still be wrong or be talked into a bad **proposal**. Read the text above the button.
- A web page can still lie to it. Check important facts.
- What it reads goes to Anthropic; voice goes to Google. Tell your team.
- The WhatsApp bridge is an unofficial client. WhatsApp can block accounts that use one.
