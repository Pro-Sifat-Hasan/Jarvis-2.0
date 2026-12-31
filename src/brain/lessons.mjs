// What the bot learned from its own mistakes: short rules it gives itself, read before every answer.
// Only the owner and the core team can cause one. What was learned in private stays with the owner alone.
// Kept in <dataDir>/lessons.json; edit or delete freely.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clean } from './vault.mjs'

const MAX = 40, LONG = 300
export function createLessons({ dir, now = Date.now }) {
  const FILE = join(dir, 'lessons.json')
  const load = () => { try { return JSON.parse(readFileSync(FILE, 'utf8')) } catch { return [] } }
  const save = l => { writeFileSync(`${FILE}.tmp`, JSON.stringify(l, null, 1)); renameSync(`${FILE}.tmp`, FILE) }
  return {
    /** With a number it replaces that one. False when it was not kept. */
    keep({ number, text, secret = false }) {
      const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, LONG), all = load(), old = all.find(x => x.number === number)
      if (!t || clean(t) !== t) return false
      if (old) Object.assign(old, { text: t, secret, at: now() })
      else if (all.some(x => x.text.toLowerCase() === t.toLowerCase())) return false
      else all.push({ number: Math.max(0, ...all.map(x => x.number)) + 1, text: t, secret, at: now() })
      // The oldest go first when there are too many.
      save(all.sort((a, b) => a.at - b.at).slice(-MAX))
      return true
    },
    drop(number) { const all = load(), left = all.filter(x => x.number !== number); if (left.length === all.length) return false; save(left); return true },
    /** secret: those learned in private, else the ones everybody's answers may use. */
    text: ({ secret = false } = {}) => load().filter(x => Boolean(x.secret) === secret).map(x => `${x.number}. ${x.text}`).join('\n'),
  }
}
/** [[LESSON: …]], [[LESSON FOR ALL: …]], [[LESSON 4: better words]], [[LESSON 4 GONE]] */
export const lessonsIn = text => [...text.matchAll(/\[\[LESSON(?:\s+#?(\d+))?(\s+FOR ALL)?(\s+GONE)?\s*:?\s*([\s\S]*?)\]\]/g)].map(x => ({ number: Number(x[1]) || undefined, forAll: Boolean(x[2]), gone: Boolean(x[3]), text: x[4].trim() })).filter(x => (x.gone ? x.number : x.text)).slice(0, 2)
export const withoutLessons = text => text.replace(/\s*\[\[LESSON\b[\s\S]*?\]\]/g, '').trim()
