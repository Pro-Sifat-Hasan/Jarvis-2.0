// Changes in the owner's own notes, and their backup. A change is only made after the owner pressed
// the button (hands/actions.mjs); every change is one git commit, so it can be undone.
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { clean } from './vault.mjs'

const exec = promisify(execFile)
export function createNotes({ path, timeout = 60_000 } = {}) {
  const root = path && resolve(path)
  const git = async (...a) => (await exec('git', ['-C', root, ...a], { windowsHide: true, timeout, maxBuffer: 8e6, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })).stdout.trim()
  function fileOf(name) {
    if (!root) throw new Error('There is no notes folder in config.json (vault.path).')
    const f = resolve(root, normalize(String(name))), rel = relative(root, f)
    if (!rel || rel.startsWith('..') || resolve(root, rel) !== f || !f.endsWith('.md') || rel.split(sep).some(p => p.startsWith('.'))) throw new Error('Only .md notes inside the notes folder can be changed.')
    // No way out through a link, also not through a linked folder.
    let there = f; while (!existsSync(there)) there = dirname(there)
    if (relative(realpathSync(root), realpathSync(there)).startsWith('..') || (existsSync(f) && lstatSync(f).isSymbolicLink())) throw new Error('That note is a link to another place.')
    return f
  }
  /** What the note would look like. change: { note, find, replace } | { note, append } | { note, content } (a new note). */
  function plan({ note, find, replace, append, content }) {
    const f = fileOf(note), old = existsSync(f) ? readFileSync(f, 'utf8') : null, win = old?.includes('\r\n'), n = t => String(t).replace(/\r\n/g, '\n')
    let text = old === null ? null : n(old)
    if (find != null) {
      if (text === null) throw new Error('That note does not exist.')
      const parts = text.split(n(find))
      if (!n(find) || parts.length !== 2) throw new Error(`The text to replace is ${parts.length > 2 ? 'there more than once; give more of it' : 'not in the note'}.`)
      text = parts.join(n(replace ?? ''))
    } else if (append != null) text = `${(text ?? '').trimEnd()}\n${n(append).trim()}\n`.trimStart()
    else if (content != null) { if (text !== null) throw new Error('That note exists already. Change a part of it with "find" and "replace", or use "append".'); text = `${n(content).trim()}\n` } else throw new Error('Nothing to change.')
    const added = find != null ? n(replace ?? '') : n(append ?? content)
    if (clean(added) !== added) throw new Error('This looks like it holds a password, key or card number. Those never go into the notes.')
    return { file: f, text: win ? text.replaceAll('\n', '\r\n') : text }
  }
  async function push() { await git('push', '-q').catch(async () => { await git('pull', '-q', '--rebase', '--autostash'); await git('push', '-q') }) }
  return {
    ready: Boolean(root),
    check: change => void plan(change),
    async change(change) {
      const { file, text } = plan(change), name = relative(root, file)
      mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text)
      if (!existsSync(join(root, '.git'))) return 'Saved. The notes folder is not in git, so there is no backup.'
      await git('add', '--', name)
      await git('commit', '-q', '-m', `docs: ${String(change.why || `update ${name}`).replace(/\s+/g, ' ').slice(0, 90)}`, '--', name)
      try { await push(); return 'Saved and backed up.' } catch { return 'Saved here. The backup to GitHub did not work now; I try again later.' }
    },
    /** Commits and pushes what the owner changed. 'nothing' | 'saved'; throws when a secret is found or the push fails. */
    async backup() {
      if (!root || !existsSync(join(root, '.git'))) return 'nothing'
      const dirty = await git('status', '--porcelain')
      if (dirty) {
        await git('add', '-A')
        try { await exec('gitleaks', ['git', '--staged', '--no-banner', '--redact', root], { windowsHide: true, timeout }) } catch (e) {
          await git('reset', '-q')
          throw new Error(e.code === 'ENOENT' ? 'gitleaks is not installed, so nothing was uploaded' : 'something in the notes looks like a password or key, so nothing was uploaded')
        }
        await git('commit', '-q', '-m', 'docs: daily backup of my notes')
      }
      const ahead = await git('rev-list', '--count', '@{u}..HEAD').catch(() => '1')
      if (!dirty && ahead === '0') return 'nothing'
      await push()
      return 'saved'
    },
  }
}
