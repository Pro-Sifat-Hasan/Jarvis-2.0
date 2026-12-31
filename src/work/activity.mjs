// What the bot is doing right now, and what it finished or could not finish lately: development and background
// tasks. Every answer, in chats and calls, gets this list from the program, so the bot never has to guess
// whether something was started. Kept in <dataDir>/activity.json.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const KEEP = 30, FRESH = 3 * 86_400_000

export function createActivity({ dir, now = Date.now }) {
  const FILE = join(dir, 'activity.json')
  let list = [], saved = 0
  try { if (existsSync(FILE)) list = JSON.parse(readFileSync(FILE, 'utf8')) } catch { list = [] }
  const save = () => { saved = now(); list = list.slice(-KEEP); writeFileSync(`${FILE}.tmp`, JSON.stringify(list)); renameSync(`${FILE}.tmp`, FILE) }
  const minutes = ms => { const m = Math.round(ms / 60_000); return m < 1 ? 'less than a minute' : m < 90 ? `${m} minutes` : `${Math.round(m / 60)} hours` }
  const open = x => x.state === 'waiting' || x.state === 'running'
  const get = id => list.find(x => x.id === id)
  return {
    get, open: () => list.filter(open),
    /** kind: 'development' | 'task'. private: only for the owner alone. */
    add({ kind, title, details = '', who, whoId, channel, private: secret = false, state = 'running', job = null }) {
      const x = { id: Math.max(0, ...list.map(i => i.id)) + 1, kind, title, details: details.slice(0, 6000), who, whoId, channel, private: secret, state, at: now(), step: '', ...(job && { job }) }
      list.push(x); save()
      return x.id
    },
    /** True only the first time: a second press on the same button changes nothing. */
    again(id) { const x = get(id); if (!x || open(x) || x.repeated) return null; x.repeated = true; save(); return x },
    /** What it is doing at this moment, in a few words. */
    step(id, step) { const x = get(id); if (!x || !open(x)) return; if (x.state === 'waiting') { x.state = 'running'; x.at = now() } x.step = String(step).slice(0, 200); if (now() - saved > 5000) save() },
    end(id, state, result = '') { const x = get(id); if (!x || !open(x)) return; Object.assign(x, { state, result: String(result).slice(0, 700), ended: now() }); save() },
    /** After a restart: what was cut off. */
    cutOff() { const cut = list.filter(open); for (const x of cut) Object.assign(x, { state: 'interrupted', result: 'the program restarted', ended: now() }); if (cut.length) save(); return cut },
    /** For an answer to this person, here. The owner knows of all work; private work only when alone. */
    view({ asker, owner, channel, alone }) {
      const mine = list.filter(x => (x.private ? owner && alone : owner || x.whoId === asker || x.channel === channel))
      const show = x => ({ number: x.id, kind: x.kind, title: x.title, asked_by: x.who, ...(x.state === 'waiting' ? { state: 'waiting for its turn' } : open(x) ? { state: 'running now', since: `${minutes(now() - x.at)} ago`, doing: x.step || 'starting' } : { state: x.state, when: `${minutes(now() - x.ended)} ago`, result: x.result, ...(x.state !== 'done' && x.details && { original_request: x.details.slice(0, 3000) }) }) })
      return { working_now: mine.filter(open).map(show), finished_lately: mine.filter(x => !open(x) && now() - x.ended < FRESH).slice(-6).map(show) }
    },
  }
}
