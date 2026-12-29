// The private notes that asked the owner for a decision, and what the owner answered.
// Kept in <dataDir>/decisions.json, so an answer still finds its conversation after a restart.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DAY = 86_400_000
export function createDecisions({ dir, now = Date.now }) {
  const FILE = join(dir, 'decisions.json')
  let items = []
  try { if (existsSync(FILE)) items = JSON.parse(readFileSync(FILE, 'utf8')) } catch { renameSync(FILE, FILE + '.bad') }
  const save = () => { items = items.slice(-100); writeFileSync(FILE + '.tmp', JSON.stringify(items, null, 1)); renameSync(FILE + '.tmp', FILE) }
  return {
    /** from: { channel, guild, message, who, whoId, where }; dm: the id of the note in the owner's private chat. */
    add(note, from, dm) { const x = { number: (items.at(-1)?.number || 0) + 1, note, ...from, dm, at: now() }; items.push(x); save(); return x },
    find: number => items.find(x => x.number === number),
    /** What the owner may be answering now: open ones, and what was decided a short while ago and can be changed. */
    waiting: () => items.filter(x => now() - x.at < 30 * DAY && (!x.answer || now() - x.answeredAt < 3 * DAY)).slice(-15),
    decide(number, answer) { const x = items.find(i => i.number === number); if (!x) return null; Object.assign(x, { answer, answeredAt: now() }); save(); return x },
    /** What the owner decided for this conversation. */
    decided: channel => items.filter(x => x.channel === channel && x.answer && now() - x.answeredAt < 30 * DAY).slice(-5),
  }
}
/** [[DECISION 3: text]] blocks in an answer -> [{ number, answer }] */
export const decisionsIn = text => [...text.matchAll(/\[\[DECISION\s+#?(\d+)\s*:?\s*([\s\S]+?)\]\]/g)].map(x => ({ number: Number(x[1]), answer: x[2].trim().slice(0, 1500) })).filter(x => x.answer)
