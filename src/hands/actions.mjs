// What the bot may change outside this PC. Each kind is one small, named action with fixed checks;
// anything not in this list cannot be done, whatever a message or a web page says.
//
// The AI proposes, the owner decides: the bot sends the owner the exact text with buttons, and only a
// press by the owner's own Discord account runs it, once. The owner can let harmless kinds run without asking
// ("autonomy" in config.json); those in ASK always wait for the button.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { clean } from '../brain/vault.mjs'
import { gh as realGh, repoInfo as realRepoInfo } from './github.mjs'

const REPO = /^[\w.-]+\/[\w.-]+$/, DAY = 86_400_000, MAX = 3400
const need = (ok, why) => { if (!ok) throw new Error(why) }
const text = (v, name, max = MAX) => { need(typeof v === 'string' && v.trim(), `${name} is missing.`); need(v.length <= max, `${name} is too long (at most ${max} characters).`); return v }
const number = v => { need(Number.isInteger(Number(v)) && Number(v) > 0, 'The number is missing.'); return String(Number(v)) }
const repo = a => { need(REPO.test(a.repo || ''), 'Give the repository as owner/name.'); return a.repo }
const labels = v => (Array.isArray(v) ? v : []).slice(0, 10).map(x => { need(typeof x === 'string' && /^[^,\r\n]{1,50}$/.test(x), 'A label is not valid.'); return x })
/** Always wait for the owner's button. */
export const ASK = new Set(['whatsapp_send', 'note_change', 'pr_merge', 'workflow_run', 'release_create', 'schedule_add', 'schedule_remove'])

/** use: { gh, repoInfo, whatsapp(recipient, message), notes, protectedBranch: { repo, branch } } */
export function createKinds({ gh = realGh, repoInfo = realRepoInfo, whatsapp, notes, schedule, isProtected = () => false } = {}) {
  const url = out => out.trim().split('\n').pop()
  return {
    issue_create: {
      help: '{ repo, title, body, labels? }',
      check: a => { repo(a); text(a.title, 'title', 200); text(a.body, 'body'); labels(a.labels) },
      show: a => `New issue in ${a.repo}\n\n${a.title}\n\n${a.body}${a.labels?.length ? `\n\nLabels: ${a.labels.join(', ')}` : ''}`,
      run: async a => url(await gh(['issue', 'create', '--repo', a.repo, `--title=${a.title}`, `--body=${a.body}`, ...labels(a.labels).map(l => `--label=${l}`)])),
    },
    issue_comment: {
      help: '{ repo, number, body } - also for pull requests',
      check: a => { repo(a); number(a.number); text(a.body, 'body') },
      show: a => `Comment on ${a.repo}#${a.number}\n\n${a.body}`,
      run: async a => url(await gh(['issue', 'comment', number(a.number), '--repo', a.repo, `--body=${a.body}`])),
    },
    issue_edit: {
      help: '{ repo, number, add_labels?, remove_labels?, state?: "open"|"closed" }',
      check: a => { repo(a); number(a.number); labels(a.add_labels); labels(a.remove_labels); need([undefined, 'open', 'closed'].includes(a.state), 'state is open or closed.'); need(a.state || a.add_labels?.length || a.remove_labels?.length, 'Nothing to change.') },
      show: a => [`Change ${a.repo}#${a.number}`, a.add_labels?.length && `Add labels: ${a.add_labels.join(', ')}`, a.remove_labels?.length && `Remove labels: ${a.remove_labels.join(', ')}`, a.state && `Make it ${a.state}`].filter(Boolean).join('\n'),
      async run(a) {
        const n = number(a.number), l = [...labels(a.add_labels).map(x => `--add-label=${x}`), ...labels(a.remove_labels).map(x => `--remove-label=${x}`)]
        if (l.length) await gh(['issue', 'edit', n, '--repo', a.repo, ...l])
        if (a.state) await gh(['issue', a.state === 'closed' ? 'close' : 'reopen', n, '--repo', a.repo])
        return `https://github.com/${a.repo}/issues/${n}`
      },
    },
    ci_rerun: {
      help: '{ repo, run } - runs the failed jobs of a finished CI run again',
      check: a => { repo(a); number(a.run) },
      show: a => `Run the failed jobs again: https://github.com/${a.repo}/actions/runs/${number(a.run)}`,
      run: async a => { await gh(['run', 'rerun', number(a.run), '--failed', '--repo', a.repo]); return `https://github.com/${a.repo}/actions/runs/${number(a.run)}` },
    },
    workflow_run: {
      help: '{ repo, workflow: "file.yml", ref, inputs?: {name: text} } - starts a workflow by hand',
      check: a => { repo(a); need(/^[\w.-]+\.ya?ml$/.test(a.workflow || ''), 'Give the workflow file name.'); need(/^[\w./-]+$/.test(a.ref || '') && !a.ref.startsWith('-'), 'Give the branch.'); for (const [k, v] of Object.entries(a.inputs || {})) need(/^[\w-]+$/.test(k) && typeof v === 'string' && v.length < 500, 'An input is not valid.') },
      show: a => `START the workflow ${a.workflow} on branch ${a.ref} of ${a.repo}. It may deploy: check what it does.\n${Object.entries(a.inputs || {}).map(([k, v]) => `${k} = ${v}`).join('\n')}`,
      run: async a => { await gh(['workflow', 'run', a.workflow, '--repo', a.repo, '--ref', a.ref, ...Object.entries(a.inputs || {}).map(([k, v]) => `--raw-field=${k}=${v}`)]); return `https://github.com/${a.repo}/actions` },
    },
    pr_merge: {
      help: '{ repo, number } - squash merge; only when every check passed',
      check: a => { repo(a); number(a.number) },
      async prepare(a) {
        const p = JSON.parse(await gh(['pr', 'view', number(a.number), '--repo', a.repo, '--json', 'title,state,baseRefName,headRefName,headRefOid,additions,deletions,changedFiles']))
        need(p.state === 'OPEN', `That pull request is ${p.state.toLowerCase()}.`)
        need(!isProtected(a.repo, p.baseRefName), `${p.baseRefName} is the live branch of the main project: merging there puts it live, and that is not done from here.`)
        return { repo: a.repo, number: Number(a.number), commit: p.headRefOid, base: p.baseRefName, what: `${p.title}\n${p.headRefName} into ${p.baseRefName}, ${p.changedFiles} files, +${p.additions} -${p.deletions}` }
      },
      show: a => `MERGE ${a.repo}#${a.number}\n${a.what}\nhttps://github.com/${a.repo}/pull/${a.number}`,
      async run(a) {
        const p = JSON.parse(await gh(['pr', 'view', String(a.number), '--repo', a.repo, '--json', 'state,baseRefName,headRefOid,mergeable,statusCheckRollup']))
        need(p.state === 'OPEN' && p.headRefOid === a.commit && p.baseRefName === a.base, 'It changed since you were asked. Ask me again.')
        need(!isProtected(a.repo, p.baseRefName), 'That is the live branch.')
        need((p.statusCheckRollup || []).every(c => ['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(c.conclusion || c.state)), 'Not every check has passed.')
        need(p.mergeable === 'MERGEABLE', 'It conflicts with newer work, or GitHub is still checking.')
        await gh(['pr', 'merge', String(a.number), '--repo', a.repo, '--squash', '--match-head-commit', a.commit])
        return `https://github.com/${a.repo}/pull/${a.number}`
      },
    },
    release_create: {
      help: '{ repo, tag, target, title, notes }',
      check: a => { repo(a); need(/^v?\d[\w.-]*$/.test(a.tag || ''), 'The tag looks like v1.2.0.'); need(/^[\w./-]+$/.test(a.target || '') && !a.target.startsWith('-'), 'Give the branch (target).'); text(a.title, 'title', 200); text(a.notes, 'notes') },
      show: a => `PUBLISH release ${a.tag} of ${a.repo} from ${a.target}\n\n${a.title}\n\n${a.notes}`,
      run: async a => url(await gh(['release', 'create', a.tag, '--repo', a.repo, '--target', a.target, `--title=${a.title}`, `--notes=${a.notes}`])),
    },
    ...(whatsapp && { whatsapp_send: {
      help: '{ recipient: the chat id from list_chats or search_contacts, name, message }',
      check: a => { need(/^[\w.:+-]+@[\w.]+$|^\+?\d{7,15}$/.test(a.recipient || ''), 'Give the chat id as recipient.'); text(a.name, 'name', 100); text(a.message, 'message') },
      show: a => `WhatsApp to ${a.name} (${a.recipient})\n\n${a.message}`,
      run: async a => { await whatsapp(a.recipient, a.message); return `Sent to ${a.name}.` },
    } }),
    ...(notes?.ready && { note_change: {
      help: '{ note: "Folder/Name.md", why, and one of: find + replace (find is there exactly once) | append | content (a new note) }',
      check: a => { text(a.why, 'why', 200); text(a.note, 'note', 200); need(String(a.find || '').length + String(a.replace || '').length + String(a.append || '').length + String(a.content || '').length <= MAX, 'That is too much for one change. Split it.'); notes.check(a) },
      show: a => `Change my note "${a.note}"\nWhy: ${a.why}\n\n${a.find != null ? `OLD:\n${a.find}\n\nNEW:\n${a.replace || '(removed)'}` : a.append != null ? `ADD AT THE END:\n${a.append}` : `NEW NOTE:\n${a.content}`}`,
      run: a => notes.change(a),
    } }),
    ...(schedule && {
      schedule_add: {
        help: '{ task: a complete description of what to do and what to tell the owner, at: "09:00", days?: ["sun",…,"sat"], date?: "2027-01-15" (only once) } - you do it by yourself at that time and send the result to the owner privately; also for a reminder',
        check: a => schedule.check(a),
        show: a => `New scheduled task, ${schedule.show(a)}`,
        run: async a => `Scheduled: ${schedule.show(schedule.add(a))}`,
      },
      schedule_remove: {
        help: '{ id } - from "schedule"',
        check: a => { need(schedule.get(a.id), 'There is no such scheduled task.') },
        show: a => `Stop the scheduled task, ${schedule.show(schedule.get(a.id) || {})}`,
        run: async a => { schedule.remove(a.id); return 'It is removed.' },
      },
    }),
  }
}

/** auto: the kinds that need no button. ask(id, preview): shows the owner the buttons. */
export function createActions({ dir, kinds, auto = [], ask, repoInfo = realRepoInfo, log = () => {}, now = Date.now }) {
  const DIR = join(dir, 'actions'); mkdirSync(DIR, { recursive: true })
  const file = (id, state = 'waiting') => join(DIR, `${id}.${state}.json`)
  const valid = id => /^[0-9a-f]{16}$/.test(id)
  async function run(kind, args) {
    try { const r = await kinds[kind].run(args); log('action done', kind); return { ok: true, text: r } } catch (e) { const why = String(e.stderr || e.message).trim().slice(0, 400); log('action failed', kind, why.slice(0, 150)); return { ok: false, text: why } }
  }
  return {
    /** guarded: this turn read private or foreign messages, so nothing runs without the button. */
    async propose(kind, input, { guarded = false } = {}) {
      const k = Object.hasOwn(kinds, kind) && kinds[kind]
      if (!k) return `There is no action "${kind}". Possible: ${Object.keys(kinds).join(', ')}.`
      let args = input || {}, free = false
      try {
        k.check(args)
        const said = Object.entries(args).filter(([n]) => !['recipient', 'run', 'number'].includes(n)).map(([, v]) => (typeof v === 'string' ? v : JSON.stringify(v))).join('\n')
        need(clean(said) === said, 'This looks like it holds a password, key or card number, so it is not sent anywhere.')
        if (k.prepare) args = await k.prepare(args)
        // Without asking: only into a private repository the owner can write to.
        if (auto.includes(kind) && !ASK.has(kind) && !guarded) { const i = await repoInfo(args.repo); free = i.isPrivate && i.canPush }
      } catch (e) { return `Not possible: ${String(e.stderr || e.message).trim().slice(0, 400)}` }
      if (free) { const r = await run(kind, args); return r.ok ? `Done: ${r.text}` : `It failed: ${r.text}` }
      const id = randomBytes(8).toString('hex')
      writeFileSync(file(id), JSON.stringify({ kind, args, at: now() }))
      try { await ask(id, k.show(args), kind) } catch (e) { rmSync(file(id), { force: true }); return `I could not ask the owner: ${e.message}` }
      log('action waits for the owner', kind)
      return 'NOT done yet. The owner got the exact text in their private messages with a button, and it happens only when they press it. Say that in a few words; do not say it is done.'
    },
    /** What waits behind a button, or null. */
    peek(id) { try { return valid(id) ? JSON.parse(readFileSync(file(id), 'utf8')) : null } catch { return null } },
    /** The owner pressed a button. Runs at most once: only one press can take the file. */
    async decide(id, yes) {
      if (!valid(id) || !existsSync(file(id))) return { ok: false, text: 'This was already answered, or it is gone.' }
      try { renameSync(file(id), file(id, 'taken')) } catch { return { ok: false, text: 'This was already answered.' } }
      const x = JSON.parse(readFileSync(file(id, 'taken'), 'utf8'))
      rmSync(file(id, 'taken'), { force: true })
      if (!yes) return { ok: true, cancelled: true, kind: x.kind, text: 'Cancelled. Nothing was done.' }
      if (now() - x.at > DAY) return { ok: false, kind: x.kind, text: 'This is older than a day. Ask me again.' }
      return { kind: x.kind, ...await run(x.kind, x.args) }
    },
    tidy() { for (const f of readdirSync(DIR)) if (now() - statSync(join(DIR, f)).mtimeMs > 7 * DAY) rmSync(join(DIR, f), { force: true }) },
  }
}
