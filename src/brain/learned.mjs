// What people asked the bot to remember, one line each in <dataDir>/learned.md. Edit or delete lines freely.
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { config, DATA, ROOT } from '../config.mjs'

const LEARNED = join(DATA, 'learned.md')
/** Who may ask for a build: Discord ids in builders.json. Read fresh, so an edit works at once. */
export const builders = () => { try { return Object.keys(JSON.parse(readFileSync(join(ROOT, 'builders.json'), 'utf8'))) } catch { return [] } }
export const learned = () => { try { return readFileSync(LEARNED, 'utf8').slice(-6000) } catch { return '' } }
export function learn(person, name, fact) {
  if (![config.ownerId, ...builders()].includes(person)) return `Only ${config.ownerName} and the core team can teach you facts. Say so kindly.`
  const line = fact.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (!line) return 'There was nothing to remember.'
  if (/pass ?word|\botp\b|\bpin\b|api.?key|secret|token|\d{12,}/i.test(line)) return 'Not saved: passwords, codes and keys are never kept. Say so.'
  appendFileSync(LEARNED, `- ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, from ${name}: ${line}\n`)
  return 'Saved. You know it in later calls and chats too.'
}
