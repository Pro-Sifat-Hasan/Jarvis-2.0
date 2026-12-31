// The bot's memory of its own work: the pull requests it opened, the questions it
// is waiting on, and when to remind somebody. Kept in <dataDir>/work.json.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { config, DATA } from '../config.mjs'

const FILE = join(DATA, 'work.json'), HOUR = 3_600_000
let items = []
try { if (existsSync(FILE)) items = JSON.parse(readFileSync(FILE, 'utf8')) } catch { renameSync(FILE, FILE + '.bad') }
const save = () => { items = items.slice(-60); writeFileSync(FILE + '.tmp', JSON.stringify(items, null, 1)); renameSync(FILE + '.tmp', FILE) }

/** Adds a pull request, or changes the one with the same number. */
export function remember(pr, patch) {
  let x = items.find(i => i.pr === pr)
  if (!x) items.push((x = { pr }))
  Object.assign(x, patch); save()
  return x
}
export const find = pr => items.find(i => i.pr === pr)
/** A number of its own for a pull request in another repository. */
export const keyFor = url => items.find(i => i.url === url)?.pr ?? Math.max(100_000, ...items.map(i => i.pr)) + 1
export const inChannel = channel => items.filter(i => i.channel === channel).slice(-6)
/** The latest work everywhere, for the owner. */
export const latest = () => items.slice(-12)
export const waitingFor = (channel, person) => items.some(i => i.channel === channel && i.whoId === person && i.state === 'open' && i.questions?.length)
/** Finished work nobody has been told about yet. */
export const untold = () => items.filter(i => i.untold && i.state === 'open').map(i => i.pr)
const openItems = () => items.filter(i => i.state === 'open')

/** Whose answer is overdue now. online(id) is true, false, or null when unknown. */
export function overdue(now, online) {
  const r = { firstHours: 3, onlineMinutes: 45, againHours: 20, from: 10, to: 21, ...config.reminders }
  const hour = new Date(now).getHours()
  if (r.off || hour < r.from || hour >= r.to) return []
  return openItems().filter(i => {
    if (!i.questions?.length || (i.reminded || 0) >= 2) return false
    const quiet = now - (i.remindedAt || i.askedAt)
    if (i.reminded) return quiet > r.againHours * HOUR
    // Online: ask again soon. Offline: wait until they are back, at most a day.
    const here = online(i.whoId)
    return quiet > (here === true ? r.onlineMinutes / 60 : here === null ? r.firstHours : r.againHours) * HOUR
  })
}
