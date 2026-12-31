// Tasks the owner wants done by themselves at a certain time, every day, on some days, or once.
// Added and removed only with the owner's button (hands/actions.mjs). Each task runs like a question of the owner
// in their private chat, and its result goes only there.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MAX = 20, TIME = /^([01]\d|2[0-3]):[0-5]\d$/, HOUR = 3_600_000
const pad = n => String(n).padStart(2, '0')
/** The day here, as 2026-12-31. */
export const dayOf = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
/** That time on the day of t. */
export const atTime = (t, hhmm) => { const d = new Date(t), [h, m] = hhmm.split(':').map(Number); d.setHours(h, m, 0, 0); return d.getTime() }
export const isTime = v => TIME.test(v || '')

export function createSchedule({ dir, now = Date.now }) {
  const FILE = join(dir, 'schedule.json')
  const all = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : [])
  const save = l => { writeFileSync(`${FILE}.tmp`, JSON.stringify(l, null, 1)); renameSync(`${FILE}.tmp`, FILE) }
  const need = (ok, why) => { if (!ok) throw new Error(why) }
  const show = x => `${x.date ? `once on ${x.date}` : x.days?.length && x.days.length < 7 ? `every ${x.days.join(', ')}` : 'every day'} at ${x.at}: ${x.task}`
  return {
    all, show,
    check(a) {
      need(typeof a.task === 'string' && a.task.trim() && a.task.length <= 1500, 'Say what to do (task), at most 1500 characters.')
      need(isTime(a.at), 'at is a time like 09:00 or 18:30.')
      need(a.days == null || (Array.isArray(a.days) && a.days.every(d => DAYS.includes(d))), `days are ${DAYS.join(', ')}.`)
      need(!(a.date && a.days?.length), 'Give days or a date, not both.')
      need(a.date == null || (/^\d{4}-\d\d-\d\d$/.test(a.date) && atTime(`${a.date}T00:00`, a.at) > now()), 'date is a day to come, like 2027-01-15.')
      need(all().length < MAX, `There are ${MAX} tasks already. Remove one first.`)
    },
    add(a) {
      this.check(a)
      const x = { id: randomBytes(3).toString('hex'), task: a.task.trim(), at: a.at, ...(a.days?.length && { days: a.days }), ...(a.date && { date: a.date }), added: now(), last: 0 }
      save([...all(), x]); return x
    },
    get: id => all().find(x => x.id === id),
    remove(id) { save(all().filter(x => x.id !== id)) },
    /** The tasks whose time has come, marked as taken. After a time off they still run, a few hours late at most. */
    take() {
      const t = now(), list = all(), due = list.filter(x => {
        const time = atTime(x.date ? `${x.date}T00:00` : t, x.at)
        return (x.date || !x.days || x.days.includes(DAYS[new Date(t).getDay()])) && time > x.added && x.last < time && t >= time && t - time < (x.date ? 24 : 3) * HOUR
      })
      if (due.length) save(list.map(x => (due.includes(x) ? { ...x, last: t } : x)).filter(x => !(x.date && due.some(d => d.id === x.id))))
      return due
    },
  }
}
