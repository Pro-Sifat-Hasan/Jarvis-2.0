// The questions the bot asked with buttons or a form, until they are answered. Each counts once.
// Kept in <dataDir>/questions.json, so a button still works after a restart.
import { randomBytes } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const KEEP = 30 * 86_400_000
export function createQuestions({ dir, now = Date.now }) {
  const FILE = join(dir, 'questions.json')
  let items = []
  try { items = JSON.parse(readFileSync(FILE, 'utf8')) } catch {}
  const save = () => { items = items.filter(x => now() - x.at < KEEP).slice(-100); writeFileSync(`${FILE}.tmp`, JSON.stringify(items)); renameSync(`${FILE}.tmp`, FILE) }
  return {
    newId: () => randomBytes(8).toString('hex'),
    /** x: { id, whoId, who, channel, message, questions } */
    add(x) { items.push({ ...x, at: now() }); save() },
    get: id => items.find(x => x.id === id),
    /** Only the first one gets it. */
    take(id) { const x = items.find(i => i.id === id); if (x) { items = items.filter(i => i !== x); save() } return x || null },
    /** What this person has not answered here. */
    open: (channel, whoId) => items.filter(x => x.channel === channel && x.whoId === whoId),
  }
}
