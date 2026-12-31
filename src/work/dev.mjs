// The development desk: turns a teammate's request into a pull request.
//
// Claude edits a separate clone of the project (<dataDir>/dev-repo; the owner's other repositories: <dataDir>/repos) with file tools
// only: no shell, no network. This script, not the AI, runs the checks, commits,
// pushes a NEW branch and opens the pull request. It never merges and never deploys.
// Use checks that compile or lint; leave running the tests to CI on GitHub.
import { execFile, spawn } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { claudeExe, MODEL, NO_HELPERS, think, usage } from '../claude.mjs'
import { repoInfo } from '../hands/github.mjs'
import { config, DATA, local, PROMPTS } from '../config.mjs'

const HOME = DATA, DEV = config.dev || {}, BASE = DEV.baseBranch || 'main'
const REPO = join(HOME, 'dev-repo')
const STATE = join(HOME, 'job.json')   // the job that runs now
const LIST = join(HOME, 'jobs.json')   // every job not finished yet, to survive a restart
const MAX_FILES = DEV.maxFiles || 60, ROUNDS = 4, CUTS = 2, PER_DAY = DEV.perDay || 5
const exec = promisify(execFile)
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', ...DEV.env }

async function run(cmd, args, opt = {}) {
  const r = await exec(cmd, args, { cwd: existsSync(REPO) ? REPO : HOME, env, windowsHide: true, timeout: 15 * 60_000, maxBuffer: 32e6, ...opt })
  return r.stdout
}
const MAIN = { dir: REPO, base: BASE, allowed: DEV.allowed || [], format: DEV.format, checks: DEV.checks, name: '' }
/** The folder and rules for a job: the main project, or another repository the owner can write to. */
async function deskFor(repo) {
  if (!repo) return MAIN
  const i = await repoInfo(repo)
  if (!i.canPush || !i.base) throw new Error(`I cannot write to ${repo}`)
  if (config.project?.github && i.name.toLowerCase() === config.project.github.toLowerCase()) return MAIN
  const dir = join(HOME, 'repos', i.name.replace('/', '__'))
  if (!existsSync(join(dir, '.git'))) { mkdirSync(dirname(dir), { recursive: true }); await run('gh', ['repo', 'clone', i.name, dir, '--', '-q'], { cwd: HOME }) }
  return { dir, base: i.base, allowed: null, name: i.name }
}
const gitIn = d => (...a) => run('git', a, { cwd: d.dir })
// A check returns '' when it passes, otherwise what went wrong.
const check = (cmd, args, opt) => run(cmd, args, opt).then(() => '', e => `${e.stdout || ''}\n${e.stderr || ''}`.trim().slice(-5000) || e.message)

const rules = d => readFileSync(join(PROMPTS, 'dev.md'), 'utf8').replaceAll('{OWNER}', config.ownerName).replaceAll('{ABOUT}', d.name ? `This is the repository ${d.name}.` : config.about).replaceAll('{ALLOWED}', d.allowed ? d.allowed.join(', ') : 'every normal source, test and documentation file') + (d.name ? '' : local('dev-rules.local.md'))

/** How much it may hold in mind before it is summarised. Too little, and big work goes round in circles. */
const ROOM = String(Math.min(1_000_000, Math.max(100_000, DEV.contextTokens || 400_000)))
let stopNow = null
/** The owner stops the work that runs now. */
export const stopBuild = () => { const s = stopNow; s?.(); return Boolean(s) }
/** What it is doing, in words, from one step of its work. */
function stepOf(c) {
  const f = String(c.input?.file_path || c.input?.path || '').replaceAll('\\', '/').split('/').slice(-1)[0]
  return { Read: `reading ${f}`, Grep: 'searching the code', Glob: 'searching the code', Edit: `changing ${f}`, Write: `writing ${f}`, Task: 'helpers are reading the code', Agent: 'helpers are reading the code' }[c.name] || 'thinking'
}
function agent(prompt, d, step = () => {}) {
  return new Promise((ok, fail) => {
    const [cmd, pre] = claudeExe(), model = DEV.model || MODEL
    const file = join(HOME, 'rules-dev.txt'); writeFileSync(file, rules(d))
    const p = spawn(cmd, [...pre, '-p', '--model', model, '--effort', DEV.effort || 'high', '--autocompact', ROOM, '--tools', 'Read,Grep,Glob,Edit,Write,Agent', '--disallowedTools', NO_HELPERS.join(','),
      '--permission-mode', 'acceptEdits', '--strict-mcp-config', '--safe-mode', '--restricted', '--disable-slash-commands',
      '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--system-prompt-file', file], { cwd: d.dir, windowsHide: true })
    let rest = '', last = null, err = ''
    const read = l => { try { const j = JSON.parse(l); if (j.type === 'result') last = j; else if (j.type === 'assistant' && !j.parent_tool_use_id) for (const c of j.message.content) if (c.type === 'tool_use') step(stepOf(c)) } catch {} }
    const t = setTimeout(() => { p.kill(); fail(new Error('the work took longer than 45 minutes')) }, 45 * 60_000)
    stopNow = () => { clearTimeout(t); p.kill(); fail(Object.assign(new Error('stopped by the owner'), { stopped: true })) }
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', d => { const l = (rest + d).split('\n'); rest = l.pop(); l.forEach(read) }); p.stderr.on('data', d => { err += d })
    p.on('error', e => { clearTimeout(t); fail(e) }); p.stdin.on('error', () => {})
    p.on('close', () => {
      clearTimeout(t); stopNow = null; read(rest)
      try {
        const r = last
        if (!r) throw new Error('it ended without an answer')
        usage.add('development', model, r)
        if (r.is_error) throw new Error(String(r.result).slice(0, 200))
        ok(JSON.parse(r.result.slice(r.result.indexOf('{'), r.result.lastIndexOf('}') + 1)))
      } catch (e) { fail(new Error(`no usable result (${e.message.slice(0, 120)}) ${err.slice(0, 120)}`)) }
    })
    p.stdin.end(prompt)
  })
}

const allowed = (f, d) => !d.allowed || d.allowed.some(p => (p.endsWith('/') ? f.startsWith(p) : f === p))
const FORBIDDEN = /(^|\/)(\.[^/]+|Dockerfile[^/]*|package(-lock)?\.json|go\.(mod|sum|work)|pyproject\.toml|uv\.lock|requirements[^/]*|[^/]+\.config\.[a-z]+|tsconfig[^/]*|CLAUDE\.md|conftest\.py|setup\.py)$|(^|\/)\.[^/]+\//
async function changes(d) {
  const git = gitIn(d)
  await git('add', '-A', '-N')
  return (await git('diff', '--name-status', '--no-renames', '-z', 'HEAD')).split('\0').filter(Boolean)
    .reduce((a, x, i, all) => (i % 2 ? [...a, { how: all[i - 1], file: x }] : a), [])
}
/** Reasons this change may not leave the PC. */
async function refused(list, d) {
  const bad = []
  if (list.length > MAX_FILES) bad.push(`too many files (${list.length})`)
  for (const { how, file } of list) {
    if (!allowed(file, d) || FORBIDDEN.test(file)) bad.push(`not allowed to change ${file}`)
    if (how !== 'A' && file.endsWith('.sql')) bad.push(`existing SQL file changed: ${file}`)
    if (how !== 'D' && existsSync(join(d.dir, file)) && lstatSync(join(d.dir, file)).isSymbolicLink()) bad.push(`link: ${file}`)
    if (how === 'A' && file.endsWith('.sql') && /\b(DROP\s+(TABLE|COLUMN|SCHEMA)|TRUNCATE|DELETE\s+FROM)\b/i.test(readFileSync(join(d.dir, file), 'utf8'))) bad.push(`SQL that can remove data: ${file}`)
  }
  return bad
}
// A check: {when: "folder/", in: "folder", run: [...], files: ".go"}. With "files", the
// changed files of that kind are added to the command. Formatters ("format") run first.
async function problems(list, d) {
  const due = kind => (d[kind] || []).filter(c => list.some(x => x.file.startsWith(c.when || ''))).flatMap(c => {
    const root = c.in ? c.in + '/' : ''
    const files = c.files ? list.filter(x => x.how !== 'D' && x.file.startsWith(c.when || root) && c.files.split(' ').some(e => x.file.endsWith(e))).map(x => x.file.slice(root.length)) : []
    return c.files && !files.length ? [] : [() => check(c.run[0], [...c.run.slice(1), ...files], { cwd: join(d.dir, c.in || '.') })]
  })
  for (const f of due('format')) await f()
  return (await Promise.all(due('checks').map(f => f()))).filter(Boolean)
}

/** A second pair of eyes that has not seen how the work was made. Returns the real problems it found. */
async function review(request, list, d, step) {
  if (DEV.review === false) return []
  step('checking its own work once more')
  const diff = await gitIn(d)('diff', 'HEAD')
  try {
    const t = await think(JSON.stringify({ request, changed_files: list.map(x => `${x.how} ${x.file}`), diff: diff.slice(0, 200_000) }), [], d.dir, { system: readFileSync(join(PROMPTS, 'review.md'), 'utf8') + (d.name ? '' : local('dev-rules.local.md')), effort: 'medium', purpose: 'review', contextTokens: 200_000, timeout: 10 * 60_000 })
    return (JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).problems || []).filter(x => typeof x === 'string').slice(0, 8)
  } catch { return [] } // no review is no reason to throw good work away
}

const line = (s, n) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/@/g, '@\u200b').trim().slice(0, n)
const bullets = (a, box = '-') => (a || []).slice(0, 6).map(x => `${box} ${line(x, 300)}`).join('\n')

/** Does one job. Returns {pr,title,summary,...} | {blocked} | throws. */
export async function build(job, { log, dry = false, halted = () => false, step = () => {}, knows = () => '' }) {
  const stopIfHalted = () => { if (halted()) throw new Error('the owner paused the bot') }
  stopIfHalted()
  const d = await deskFor(job.repo || job.update?.repo), git = gitIn(d)
  const stamp = new Date().toISOString().slice(2, 16).replace(/\D/g, '')
  const slug = job.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'request'
  // An update goes onto the branch of the pull request it belongs to.
  const old = job.update, branch = old ? old.branch : `${DEV.branchPrefix || 'bot'}/${slug}-${stamp}`, from = old ? branch : d.base
  await git('fetch', '-q', 'origin', `+refs/heads/${from}:refs/remotes/origin/${from}`)
  await git('reset', '-q', '--hard'); await git('clean', '-fdq')
  await git('checkout', '-q', '-B', branch, `origin/${from}`)
  const known = knows(d.name)
  const request = JSON.stringify({ ...(known && { your_notes_from_earlier_work: known }), title: job.title, request: job.spec, asked_by: job.who, channel: job.where, ...(old && { note: `This changes pull request "${old.title}", whose work is already in the folder. Its original request: ${old.spec}` }) }, null, 1)
  let said, wrong = [], list = [], reviewed = false
  /** Cut off in the middle, it goes on from what is in the folder, with a fresh mind. */
  async function go(prompt) {
    for (let cut = 0; ; cut++) try { return await agent(prompt, d, step) } catch (e) {
      if (e.stopped || halted() || cut >= CUTS) throw e
      log('build', branch, 'was cut off, goes on:', e.message.slice(0, 150)); step('going on after an interruption')
      const so = (await changes(d)).map(x => `${x.how} ${x.file}`)
      prompt = `${request}\n\nYou worked on this before and were cut off, because you had read too much at once. ${so.length ? `Your changes so far are in the working folder:\n${so.join('\n')}\nCheck them quickly and finish the rest.` : 'Nothing is changed yet.'} This time let helpers (Explore) do the reading, open only the parts of files you change, and start writing early. If it is too much for one pull request, finish one complete part and list the rest under "later".`
    }
  }
  for (let i = 0; i < ROUNDS; i++) {
    said = await go(i === 0 ? request : `${request}\n\nYour change for this request is already in the working folder (git HEAD is the original). The checks or a reviewer found the problems below. Fix those that are real, and return the full JSON for the whole change again. When a problem was a real mistake of yours, put into "learned" the rule that avoids it next time.\n\n${wrong.join('\n\n').slice(0, 12000)}`, d)
    if (said.status !== 'done') return { blocked: line(said.reason, 600) || 'The request needs more detail.' }
    list = await changes(d)
    if (!list.length) return { blocked: 'Nothing had to change in the code for this request.' }
    wrong = [...await refused(list, d)]
    if (!wrong.length) { step('compiling and checking'); wrong = await problems(list, d) }
    if (!wrong.length && !reviewed && i < ROUNDS - 1) { reviewed = true; wrong = await review(request, list, d, step); if (wrong.length) log('build', branch, 'review found', wrong.length) }
    log('build', branch, 'round', i + 1, wrong.length ? 'has problems' : 'passed', `${list.length} files`)
    if (!wrong.length) break
  }
  if (wrong.length) throw new Error('the checks still fail: ' + wrong[0].slice(0, 300))
  list = await changes(d)
  const title = /^(feat|fix|chore|docs|refactor|perf|test)(\([\w-]+\))?!?: /.test(said.title) ? line(said.title, 90) : `feat: ${line(said.title || job.title, 80)}`
  await git('add', '-A')
  const leak = await check('gitleaks', ['git', '--staged', '--no-banner', '--redact', '.'], { cwd: d.dir })
  if (leak) throw new Error('the secret scan stopped it')
  const result = { title, branch, repo: d.name, files: list.length, summary: said.summary || [], test: said.test || [], decisions: said.decisions || [], questions: (said.questions || []).slice(0, 2).map(q => line(q, 500)), people: line(said.for_people, 500), later: (said.later || []).slice(0, 6).map(x => line(x, 300)), learned: (said.learned || []).slice(0, 3), sql: list.some(x => x.file.endsWith('.sql')) }
  if (dry) return result
  stopIfHalted()
  await git('commit', '-q', '-m', title, '-m', bullets(said.summary))
  // A new branch only, named here, never forced.
  await git('push', '-q', 'origin', `HEAD:refs/heads/${branch}`)
  if (old) {
    result.pr = old.url
    await run('gh', ['pr', 'comment', old.url, '--body', `Updated after the answer from ${line(job.who, 60)}:\n\n${bullets(said.summary)}`]).catch(() => {})
    return result
  }
  const body = [`## What & why\n\n${line(job.spec, 1500)}\n\nRequested by ${line(job.who, 60)} in #${line(job.where, 60)} on Discord.${job.issue ? `\n\nCloses #${job.issue}` : ''}`, `## Changes\n\n${bullets(said.summary)}`,
    `## How to check\n\n${bullets(said.test, '- [ ]')}`, said.later?.length ? `## Not in this pull request yet\n\n${bullets(said.later)}` : '', said.decisions?.length ? `## Please confirm\n\n${bullets(said.decisions, '- [ ]')}` : '',
    `## Notes\n\n${d.checks?.length ? '- Compiled and linted before opening; the tests run in CI on this PR.' : '- Nothing was run on the PC. The checks of this repository run in CI, if it has any.'}\n${result.sql ? '- **Has a database migration.** It is applied by the next deploy.\n' : ''}- Not merged and not live.`].filter(Boolean).join('\n\n')
  const f = join(HOME, 'pr-body.md'); writeFileSync(f, body)
  result.pr = (await run('gh', ['pr', 'create', ...(d.name ? ['--repo', d.name] : []), '--base', d.base, '--head', branch, '--title', title, '--body-file', f], { cwd: d.dir })).trim().split('\n').pop()
  return result
}

/** 'open' | 'merged' | 'closed', or null when GitHub does not answer. */
export const prState = url => run('gh', ['pr', 'view', url, '--json', 'state', '--jq', '.state'], { timeout: 15_000 }).then(s => s.trim().toLowerCase(), () => null)

/** The owner's merge. Only the bot's own branch, only into the development branch, never the live one, and only when every check passed. */
export const canMerge = () => DEV.ownerCanMerge === true && BASE !== (config.project?.liveBranch || 'origin/main').replace(/^origin\//, '')
export async function mergePr(url, title) {
  if (!canMerge()) return { no: 'merging is not switched on for this project' }
  const p = JSON.parse(await run('gh', ['pr', 'view', url, '--json', 'state,baseRefName,headRefName,headRefOid,mergeable,isCrossRepository,statusCheckRollup,number'], { timeout: 30_000 }))
  if (p.state !== 'OPEN') return { no: `it is already ${p.state.toLowerCase()}` }
  if (p.baseRefName !== BASE || p.isCrossRepository || !p.headRefName.startsWith(`${DEV.branchPrefix || 'bot'}/`)) return { no: 'it is not one of my own changes for the development branch' }
  const state = c => c.conclusion || c.state || c.status, checks = p.statusCheckRollup || []
  const bad = checks.filter(c => !['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(state(c)))
  if (!checks.length) return { no: 'GitHub has not tested it yet' }
  if (bad.length) return { no: bad.some(c => ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED'].includes(state(c))) ? "GitHub's tests found a problem" : "GitHub's tests are still running" }
  if (p.mergeable !== 'MERGEABLE') return { no: p.mergeable === 'CONFLICTING' ? 'it conflicts with newer work' : 'GitHub is still checking whether it fits; try again in a minute' }
  // The commit that was tested, and no other.
  await run('gh', ['pr', 'merge', url, '--squash', '--match-head-commit', p.headRefOid, '--subject', `${title} (#${p.number})`], { timeout: 60_000 })
  return await prState(url) === 'merged' ? { merged: true, into: BASE } : { no: 'GitHub did not confirm it' }
}

/** Waits for GitHub's checks: 'passed' | 'failed: names' | 'still running' | 'none'. */
export async function ciResult(pr) {
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 45_000))
    const out = await run('gh', ['pr', 'checks', pr, '--json', 'name,bucket']).catch(e => e.stdout || '')
    let c; try { c = JSON.parse(out || '[]') } catch { continue }
    if (!c.length && i >= 4) return 'none'
    if (!c.length || c.some(x => x.bucket === 'pending')) continue
    const bad = c.filter(x => x.bucket === 'fail' || x.bucket === 'cancel').map(x => x.name)
    return bad.length ? `failed: ${bad.join(', ').slice(0, 200)}` : 'passed'
  }
  return 'still running'
}

const listed = () => { try { return JSON.parse(readFileSync(LIST, 'utf8')) } catch { return [] } }
const setList = l => writeFileSync(LIST, JSON.stringify(l))
let tail = Promise.resolve(), day = '', count = 0, waiting = 0
/** Queues a job; one at a time. Returns its place in the line, or 0 when today's limit is reached. */
export function enqueueBuild(job, work) {
  const d = new Date().toDateString()
  if (d !== day) { day = d; count = 0 }
  if (count >= PER_DAY) return 0
  count++; waiting++
  const place = waiting
  setList([...listed(), job])
  tail = tail.then(async () => {
    writeFileSync(STATE, JSON.stringify(job))
    try { await work(job) } finally { waiting--; rmSync(STATE, { force: true }); setList(listed().filter(j => j.message !== job.message)) }
  }).catch(() => {})
  return place
}
/** The job that is running now, or null. */
export const current = () => { try { return JSON.parse(readFileSync(STATE, 'utf8')) } catch { return null } }
/** The jobs that a restart or shutdown cut off, once. */
export function interrupted() {
  const l = listed()
  rmSync(STATE, { force: true }); rmSync(LIST, { force: true })
  return l
}
mkdirSync(HOME, { recursive: true })
export const devReady = () => !!DEV.allowed?.length && existsSync(join(REPO, '.git'))
/** May the owner have work done in their other repositories? */
export const reposReady = () => DEV.otherRepos === true
