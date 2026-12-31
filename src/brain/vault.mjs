// The owner's own notes (config.vault), for example an Obsidian vault: a copy beside the code as "owner-vault",
// so the bot can read them and never change them. What must not be read at all is taken out here, by code:
// sections whose heading matches "hideSections", files that match "hide", and anything that looks like a key or a card number.
// Files that match "ownerOnly" are never in the copy; the bot gets them only while it talks with the owner in their DM.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|(?![\s\S]))|\b(sk|pk|rk|gsk|ghp|gho|github_pat|xox[a-z]|am_mcp|am_cmcp)[-_][\w-]{12,}|\bAIza[\w-]{20,}|\bEAA[A-Za-z0-9]{20,}|\beyJ[\w-]{15,}[\w.-]*|\b\d(?:[ -]?\d){12,18}\b|^.*\b(password|passcode|pin|cvv|otp|secret key|api key)\b\s*[:=]\s*\S.*$/gim

export function clean(text, hideSections = []) {
  const hidden = hideSections.map(h => new RegExp(h, 'i'))
  let level = 0, fence = false
  const kept = text.split(/\r?\n/).filter(l => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence
    const h = !fence && l.match(/^(#{1,6})\s+(.*)/)
    if (h && level && h[1].length <= level) level = 0
    if (h && !level && hidden.some(x => x.test(h[2]))) level = h[1].length
    return !level
  })
  return kept.join('\n').replace(SECRET, '[removed]')
}

export function createVault({ path, hide = [], ownerOnly = [], hideSections = [], index = '', always = [] } = {}, log = () => {}) {
  const never = hide.map(h => new RegExp(h, 'i')), owners = ownerOnly.map(h => new RegExp(h, 'i')), hidden = [...never, ...owners]
  const nameOf = f => relative(path, f).replaceAll('\\', '/')
  const list = (dir, wanted = n => !hidden.some(h => h.test(n))) => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const f = join(dir, e.name)
    if (e.name.startsWith('.')) return []
    return e.isDirectory() ? list(f, wanted) : e.isFile() && e.name.endsWith('.md') && wanted(nameOf(f)) ? [f] : []
  })
  return {
    /** Puts a fresh copy in dir/owner-vault when a note changed. */
    copyTo(dir) {
      if (!path) return
      const out = join(dir, 'owner-vault'), mark = join(dir, '.vault'), files = list(path)
      const want = createHash('sha1').update(JSON.stringify([hide, ownerOnly, hideSections, SECRET.source, files.map(f => { const s = statSync(f); return [f, s.size, s.mtimeMs] })])).digest('hex')
      if (existsSync(out) && existsSync(mark) && readFileSync(mark, 'utf8') === want) return
      const tmp = `${out}-${process.pid}`
      rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true })
      for (const f of files) { const to = join(tmp, relative(path, f)); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, clean(readFileSync(f, 'utf8'), hideSections)) }
      rmSync(out, { recursive: true, force: true }); renameSync(tmp, out); writeFileSync(mark, want)
      log('owner vault', files.length)
    },
    /** The owner-only notes as text. Only for an answer in the owner's DM. */
    ownerNotes() {
      if (!path || !owners.length) return ''
      try { return list(path, n => owners.some(h => h.test(n)) && !never.some(h => h.test(n))).map(f => `### ${nameOf(f)}\n${clean(readFileSync(f, 'utf8'), hideSections)}`).join('\n\n').slice(0, 40_000) } catch { return '' }
    },
    /** The notes that say who the owner is and how they work: always there when the bot is alone with them. */
    always(dir) { return path ? always.map(n => { try { return `\n\n### ${n}\n${readFileSync(join(dir, 'owner-vault', n), 'utf8').slice(0, 12_000)}` } catch { return '' } }).join('') : '' },
    /** The note that says where everything is. */
    index(dir) { if (!path || !index) return ''; try { return readFileSync(join(dir, 'owner-vault', index), 'utf8').slice(0, 10_000) } catch { return '' } },
  }
}
