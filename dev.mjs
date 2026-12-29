// The development desk: turns a teammate's request into a pull request.
//
// Claude edits a separate clone of the project (<dataDir>/dev-repo) with file tools
// only: no shell, no network. This script, not the AI, runs the checks, commits,
// pushes a NEW branch and opens the pull request. It never merges and never deploys.
// Use checks that compile or lint; leave running the tests to CI on GitHub.
import { execFile, spawn } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { config, DATA, local } from './config.mjs'

const HOME = DATA, DEV = config.dev || {}, BASE = DEV.baseBranch || 'main'
const REPO = join(HOME, 'dev-repo')
const STATE = join(HOME, 'job.json')   // the job that runs now
const LIST = join(HOME, 'jobs.json')   // every job not finished yet, to survive a restart
const MAX_FILES = DEV.maxFiles || 60, ROUNDS = 3, PER_DAY = DEV.perDay || 5
const exec = promisify(execFile)
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', ...DEV.env }

async function run(cmd, args, opt = {}) {
  const r = await exec(cmd, args, { cwd: REPO, env, windowsHide: true, timeout: 15 * 60_000, maxBuffer: 32e6, ...opt })
  return r.stdout
}
const git = (...a) => run('git', a)
// A check returns '' when it passes, otherwise what went wrong.
const check = (cmd, args, opt) => run(cmd, args, opt).then(() => '', e => `${e.stdout || ''}\n${e.stderr || ''}`.trim().slice(-5000) || e.message)

const rules = () => readFileSync(join(import.meta.dirname, 'dev-rules.md'), 'utf8').replaceAll('{OWNER}', config.ownerName).replaceAll('{ABOUT}', config.about).replaceAll('{ALLOWED}', (DEV.allowed || []).join(', ')) + local('dev-rules.local.md')

function agent(claude, prompt) {
  return new Promise((ok, fail) => {
    const [cmd, pre] = claude
    const p = spawn(cmd, [...pre, '-p', '--model', DEV.model || 'opus', '--effort', 'high', '--tools', 'Read,Grep,Glob,Edit,Write',
      '--permission-mode', 'acceptEdits', '--strict-mcp-config', '--safe-mode', '--restricted', '--disable-slash-commands',
      '--no-session-persistence', '--output-format', 'json', '--system-prompt', rules()], { cwd: REPO, windowsHide: true })
    let out = '', err = ''
    const t = setTimeout(() => { p.kill(); fail(new Error('the work took longer than 45 minutes')) }, 45 * 60_000)
    p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { err += d })
    p.on('error', e => { clearTimeout(t); fail(e) }); p.stdin.on('error', () => {})
    p.on('close', () => {
      clearTimeout(t)
      try {
        const r = JSON.parse(out)
        if (r.is_error) throw new Error(String(r.result).slice(0, 200))
        ok(JSON.parse(r.result.slice(r.result.indexOf('{'), r.result.lastIndexOf('}') + 1)))
      } catch (e) { fail(new Error(`no usable result (${e.message.slice(0, 120)}) ${err.slice(0, 120)}`)) }
    })
    p.stdin.end(prompt)
  })
}

const allowed = f => (DEV.allowed || []).some(p => (p.endsWith('/') ? f.startsWith(p) : f === p))
const FORBIDDEN = /(^|\/)(\.[^/]+|Dockerfile[^/]*|package(-lock)?\.json|go\.(mod|sum|work)|pyproject\.toml|uv\.lock|requirements[^/]*|[^/]+\.config\.[a-z]+|tsconfig[^/]*|CLAUDE\.md|conftest\.py|setup\.py)$|(^|\/)\.[^/]+\//
async function changes() {
  await git('add', '-A', '-N')
  return (await git('diff', '--name-status', '--no-renames', '-z', 'HEAD')).split('\0').filter(Boolean)
    .reduce((a, x, i, all) => (i % 2 ? [...a, { how: all[i - 1], file: x }] : a), [])
}
/** Reasons this change may not leave the PC. */
async function refused(list) {
  const bad = []
  if (list.length > MAX_FILES) bad.push(`too many files (${list.length})`)
  for (const { how, file } of list) {
    if (!allowed(file) || FORBIDDEN.test(file)) bad.push(`not allowed to change ${file}`)
    if (how !== 'A' && file.endsWith('.sql')) bad.push(`existing SQL file changed: ${file}`)
    if (how !== 'D' && existsSync(join(REPO, file)) && lstatSync(join(REPO, file)).isSymbolicLink()) bad.push(`link: ${file}`)
    if (how === 'A' && file.endsWith('.sql') && /\b(DROP\s+(TABLE|COLUMN|SCHEMA)|TRUNCATE|DELETE\s+FROM)\b/i.test(readFileSync(join(REPO, file), 'utf8'))) bad.push(`SQL that can remove data: ${file}`)
  }
  return bad
}
// A check: {when: "folder/", in: "folder", run: [...], files: ".go"}. With "files", the
// changed files of that kind are added to the command. Formatters ("format") run first.
async function problems(list) {
  const due = kind => (DEV[kind] || []).filter(c => list.some(x => x.file.startsWith(c.when || ''))).flatMap(c => {
    const root = c.in ? c.in + '/' : ''
    const files = c.files ? list.filter(x => x.how !== 'D' && x.file.startsWith(c.when || root) && c.files.split(' ').some(e => x.file.endsWith(e))).map(x => x.file.slice(root.length)) : []
    return c.files && !files.length ? [] : [() => check(c.run[0], [...c.run.slice(1), ...files], { cwd: join(REPO, c.in || '.') })]
  })
  for (const f of due('format')) await f()
  return (await Promise.all(due('checks').map(f => f()))).filter(Boolean)
}

const line = (s, n) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/@/g, '@\u200b').trim().slice(0, n)
const bullets = (a, box = '-') => (a || []).slice(0, 6).map(x => `${box} ${line(x, 300)}`).join('\n')

/** Does one job. Returns {pr,title,summary,...} | {blocked} | throws. */
export async function build(job, { claude, log, dry = false, halted = () => false }) {
  const stopIfHalted = () => { if (halted()) throw new Error('the owner paused the bot') }
  stopIfHalted()
  const stamp = new Date().toISOString().slice(2, 16).replace(/\D/g, '')
  const slug = job.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'request'
  // An update goes onto the branch of the pull request it belongs to.
  const old = job.update, branch = old ? old.branch : `${DEV.branchPrefix || 'bot'}/${slug}-${stamp}`, from = old ? branch : BASE
  await git('fetch', '-q', 'origin', `+refs/heads/${from}:refs/remotes/origin/${from}`)
  await git('reset', '-q', '--hard'); await git('clean', '-fdq')
  await git('checkout', '-q', '-B', branch, `origin/${from}`)
  const request = JSON.stringify({ title: job.title, request: job.spec, asked_by: job.who, channel: job.where, ...(old && { note: `This changes pull request "${old.title}", whose work is already in the folder. Its original request: ${old.spec}` }) }, null, 1)
  let said, wrong = [], list = []
  for (let i = 0; i < ROUNDS; i++) {
    said = await agent(claude, i === 0 ? request : `${request}\n\nYour change for this request is already in the working folder (git HEAD is the original). The checks found the problems below. Fix them and return the full JSON for the whole change again.\n\n${wrong.join('\n\n').slice(0, 12000)}`)
    if (said.status !== 'done') return { blocked: line(said.reason, 600) || 'The request needs more detail.' }
    list = await changes()
    if (!list.length) return { blocked: 'Nothing had to change in the code for this request.' }
    wrong = [...await refused(list)]
    if (!wrong.length) wrong = await problems(list)
    log('build', branch, 'round', i + 1, wrong.length ? 'has problems' : 'passed', `${list.length} files`)
    if (!wrong.length) break
  }
  if (wrong.length) throw new Error('the checks still fail: ' + wrong[0].slice(0, 300))
  list = await changes()
  const title = /^(feat|fix|chore|docs|refactor|perf|test)(\([\w-]+\))?!?: /.test(said.title) ? line(said.title, 90) : `feat: ${line(said.title || job.title, 80)}`
  await git('add', '-A')
  const leak = await check('gitleaks', ['git', '--staged', '--no-banner', '--redact', '.'])
  if (leak) throw new Error('the secret scan stopped it')
  const result = { title, branch, files: list.length, summary: said.summary || [], test: said.test || [], decisions: said.decisions || [], questions: (said.questions || []).slice(0, 2).map(q => line(q, 500)), people: line(said.for_people, 500), sql: list.some(x => x.file.endsWith('.sql')) }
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
  const body = [`## What & why\n\n${line(job.spec, 1500)}\n\nRequested by ${line(job.who, 60)} in #${line(job.where, 60)} on Discord.`, `## Changes\n\n${bullets(said.summary)}`,
    `## How to check\n\n${bullets(said.test, '- [ ]')}`, said.decisions?.length ? `## Please confirm\n\n${bullets(said.decisions, '- [ ]')}` : '',
    `## Notes\n\n- Compiled and linted before opening; the tests run in CI on this PR.\n${result.sql ? '- **Has a database migration.** It is applied by the next deploy.\n' : ''}- Not merged and not live.`].filter(Boolean).join('\n\n')
  const f = join(HOME, 'pr-body.md'); writeFileSync(f, body)
  result.pr = (await run('gh', ['pr', 'create', '--base', BASE, '--head', branch, '--title', title, '--body-file', f])).trim().split('\n').pop()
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
