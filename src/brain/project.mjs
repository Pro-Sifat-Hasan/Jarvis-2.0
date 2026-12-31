// What the bot may read about the project: a copy of the live code, the team's notes and the owner's notes.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { promisify } from 'node:util'
import { config, DATA } from '../config.mjs'
import { log } from '../discord/api.mjs'
import { createVault } from './vault.mjs'

const REPO = config.project?.repo
const LIVE = config.project?.liveBranch || 'origin/main'   // what is live
const NEXT = config.project?.nextBranch                    // built, not live yet (optional)
const VIEWS = join(DATA, 'system-view')
const SHOWN = [...(config.project?.show || ['.']), ':(exclude,glob)**/.env*', ...(config.project?.hide || []).map(p => `:(exclude)${p}`)]

// A read-only copy of the live code, renewed when a new version goes live.
const run = promisify(execFile)
const git = async (...a) => (await run('git', ['-C', REPO, ...a], { windowsHide: true, timeout: 30_000, maxBuffer: 4e6 })).stdout.trim()
/** Writes these paths of a commit into a new folder. */
async function unpack(commit, paths, dir) {
  const tar = `${dir}.tar`
  mkdirSync(dir, { recursive: true })
  await git('archive', '-o', tar, commit, '--', ...paths)
  await run(process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'tar', ['-xf', tar, '-C', dir], { windowsHide: true, timeout: 60_000 })
  rmSync(tar, { force: true })
}
// The team's own notes and decisions (config.project.notes), kept beside the code as "team-notes".
// They come from the newest branch, without the files that "hide" names: anyone on the server can ask.
const NOTES = config.project?.notes
async function addNotes(dir) {
  if (!NOTES?.paths?.length) return
  const from = NOTES.branch || NEXT || LIVE, sha = await git('rev-parse', '--short=12', from), mark = join(dir, '.notes')
  const want = `${sha} ${JSON.stringify(NOTES)}`
  if (existsSync(mark) && readFileSync(mark, 'utf8') === want) return
  const hidden = (NOTES.hide || []).map(h => new RegExp(h, 'i')), out = join(dir, 'team-notes'), tmp = `${out}-${process.pid}`
  mkdirSync(tmp, { recursive: true })
  // One archive, not one git call per note: hundreds at once run into the time limit.
  const raw = `${out}-raw-${process.pid}`
  await unpack(from, NOTES.paths, raw)
  const files = readdirSync(raw, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)).filter(f => !hidden.some(h => h.test(relative(raw, f).replaceAll('\\', '/'))))
  for (const f of files) {
    // An index line that points to a hidden note goes too.
    const text = readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*-/.test(l) || !hidden.some(h => (l.match(/\]\(([^)]+)\)/g) || []).some(x => h.test(x)))).join('\n')
    writeFileSync(join(tmp, basename(f)), text)
  }
  rmSync(raw, { recursive: true, force: true })
  rmSync(out, { recursive: true, force: true }); renameSync(tmp, out); writeFileSync(mark, want)
  log('team notes', sha, files.length)
}
/** One short line per note: enough to know which one to open, and cheap to carry along. */
export const notesIndex = dir => {
  try {
    return readFileSync(join(dir, 'team-notes', NOTES?.index || 'MEMORY.md'), 'utf8').split('\n')
      .map(l => l.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, f) => `${t} (${f})`).replace(/^\s*-\s*/, '').trim().slice(0, 220)).filter(Boolean).join('\n').slice(0, 24_000)
  } catch { return '' }
}
export const vault = createVault(config.vault, log)
let making = null
export const systemView = renew => (making ||= makeView(renew).finally(() => { making = null }))
let fetched = 0
async function makeView(renew) {
  if (!REPO) return null
  try {
    if (!fetched || (renew && Date.now() - fetched > 9 * 60_000)) { fetched = Date.now(); await git('fetch', '-q', 'origin').catch(e => log('fetch failed:', e.message.slice(0, 120))) }
    const sha = await git('rev-parse', '--short=12', LIVE)
    const dir = join(VIEWS, sha)
    if (!existsSync(dir)) {
      const tmp = join(VIEWS, `tmp-${process.pid}`)
      await unpack(LIVE, SHOWN, tmp); renameSync(tmp, dir)
      // Older copies; one still being read is removed next time.
      for (const d of readdirSync(VIEWS)) if (/^[0-9a-f]{12}$/.test(d) && d !== sha) try { rmSync(join(VIEWS, d), { recursive: true, force: true }) } catch {}
      log('system view', sha)
    }
    await addNotes(dir).catch(e => log('no team notes:', e.message.slice(0, 150)))
    try { vault.copyTo(dir) } catch (e) { log('no owner vault:', e.message.slice(0, 150)) }
    const [live_since, waiting] = await Promise.all([git('log', '-1', '--format=%cI', LIVE), NEXT ? git('log', '--format=%s', '-30', `${LIVE}..${NEXT}`) : ''])
    return { dir, live_since, built_not_live_yet: waiting.split('\n').filter(x => /^(feat|fix|perf)/.test(x)) }
  } catch (e) { log('no system view:', e.message.slice(0, 200)); return null }
}
