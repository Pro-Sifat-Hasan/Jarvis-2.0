// The owner's weekly report. They ask for it, get the draft in their private chat, change it as often as they like,
// and press the button: then exactly that text goes to the team's channel, in as many messages as it needs.
// Nothing here ever goes out by the clock.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clean } from '../brain/vault.mjs'
import { atTime, DAYS, dayOf } from './schedule.mjs'
import { between } from './standup.mjs'

const MAX = 1900, TITLE = /^[#*\s]*weekly work report/i
const one = (t, n) => clean(String(t || '')).replace(/\s+/g, ' ').trim().slice(0, n)
const list = (v, most) => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && x.trim()).map(x => one(x, 300).replace(/^(?:[-•*]|\d+[.)])\s+/, '')).slice(0, most)
const plus = (t, days) => { const d = new Date(t); d.setDate(d.getDate() + days); return d.getTime() }

/** The week a day belongs to. Without a day: the one that ends within two days, otherwise the last finished one. */
export function weekOf(now, { ends = 'fri', day = '' } = {}) {
  const t = atTime(day ? `${day}T00:00` : now, '00:00'), left = (DAYS.indexOf(ends) - new Date(t).getDay() + 7) % 7
  const last = plus(t, !day && left > 2 ? left - 7 : left)
  return { id: dayOf(last), from: plus(last, -6), to: plus(last, 1), last }
}
/** December 19–25, 2026 */
export function period({ from, last }) {
  const a = new Date(from), b = new Date(last), month = d => d.toLocaleDateString('en-US', { month: 'long' })
  const y = a.getFullYear() === b.getFullYear() ? '' : `, ${a.getFullYear()}`
  return y || a.getMonth() !== b.getMonth() ? `${month(a)} ${a.getDate()}${y} – ${month(b)} ${b.getDate()}, ${b.getFullYear()}` : `${month(a)} ${a.getDate()}–${b.getDate()}, ${b.getFullYear()}`
}

/** r: { goals, done: [{ group, points }], obstacles, plan, focus } -> the messages, each short enough for Discord and cut only between lines. */
export function layoutWeek({ name, week, r }) {
  const points = l => l.map(x => `- ${x}`).join('\n')
  const done = (Array.isArray(r.done) ? r.done : []).map(g => ({ group: one(g?.group, 80), points: list(g?.points, 15) })).filter(g => g.points.length).slice(0, 10)
  const goals = list(r.goals, 10), stones = list(r.obstacles, 8), plan = list(r.plan, 10), focus = one(r.focus, 900)
  if (!done.length) return []
  return pack([
    `# Weekly Work Report: ${name}\n**Period: ${period(week)}**`,
    goals.length && `## 1. What Were My Goals for This Week?\n${points(goals)}`,
    ...done.map((g, i) => `${i ? '' : '## 2. What Did I Accomplish?\n\n'}${g.group ? `### ${g.group}\n` : ''}${points(g.points)}`),
    `## 3. Were There Any Obstacles?\n${points(stones.length ? stones : ['No major blockers this week.'])}`,
    plan.length && `## 4. What Is My Plan for Next Week?\n${points(plan)}`,
    focus && `## 5. Overall Focus\n${focus}`,
  ].filter(Boolean))
}
/** Whole sections stay together where they fit; a longer one is cut between two lines. */
export function pack(sections, max = MAX) {
  const out = []
  const add = (t, gap) => { if (out.length && out.at(-1).length + gap.length + t.length <= max) out[out.length - 1] += gap + t; else out.push(t) }
  for (const s of sections) if (s.length <= max) add(s, '\n\n'); else s.split('\n').forEach((l, i) => add(l.slice(0, max), i ? '\n' : '\n\n'))
  return out.map(x => x.trim()).filter(Boolean)
}

/** The weekly reports of this person in a channel, oldest first: [{ ids, text, own }]. own: written by the bot, so it can be edited. */
export function reportsIn(messages, { owner, me, name }) {
  const out = []
  let open = null, before = 0
  for (const m of messages) {
    const at = Date.parse(m.timestamp), who = m.author?.id, starts = TITLE.test(m.content || '')
    if (starts) { open = who === owner || (who === me && m.content.split('\n')[0].includes(name)) ? { who, ids: [], parts: [], own: who === me } : null; if (open) out.push(open) }
    else if (open && (who !== open.who || at - before > 10 * 60_000)) {
      // After somebody else wrote, the bot's next message is an answer to them and not a part of its report.
      if (who === open.who || open.own) open = null
      continue
    }
    if (open) { open.ids.push(m.id); open.parts.push(m.content); before = at }
  }
  return out.map(({ ids, parts, own }) => ({ ids, own, text: parts.join('\n') }))
}

/**
 * cfg: { channel, ends }. work(since), calls(from, to), compose(facts) as in the standup. standups(from, to): texts of the daily standups.
 * dm(text, rev or null), recent(), post(text), edit(id, text), remove(id) talk to Discord. who(): { owner, me }.
 */
export function createWeekly({ dir, cfg = null, name, who, work, calls = () => [], standups = async () => [], compose, dm, recent, post, edit, remove, log = () => {}, now = Date.now }) {
  const FILE = join(dir, 'weekly.json')
  const load = () => { try { return existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : null } catch { return null } }
  const save = s => { writeFileSync(`${FILE}.tmp`, JSON.stringify(s)); renameSync(`${FILE}.tmp`, FILE); return s }
  const week = day => weekOf(now(), { ends: cfg?.ends, day })
  const reports = async () => reportsIn(await recent(), { ...who(), name })
  const there = (all, w) => all.findLast(r => r.text.slice(0, 300).includes(period(w)))
  let line = Promise.resolve()
  const inLine = fn => (line = line.catch(() => {}).then(fn))

  const gather = async (w, all, posted, extra) => {
    const until = Math.min(w.to, now() + 1)
    return { week: period(w), work: between(await work(w.from), w.from, until), calls: calls(w.from, until), daily_standups: await standups(w.from, until), earlier_reports: all.filter(r => r !== posted).slice(-2).map(r => r.text), owner_added: extra }
  }
  const empty = f => !f.work.length && !f.calls.length && !f.daily_standups.length && !f.owner_added.length

  async function draft(day, change) {
    const old = load(), w = week(day || (change && old?.week) || ''), all = await reports(), posted = there(all, w)
    if (w.from > now()) return 'That week has not started yet.'
    if (posted && !posted.own) return `You already posted the report for ${period(w)} yourself. I cannot change your own messages.`
    if (posted && !change) return `The report for ${period(w)} is already in the channel. Tell me what to change and I show you the new text first.`
    const s = old?.week === w.id ? old : { week: w.id, rev: 0, extra: [], parts: [], ids: [] }
    const extra = change ? [...s.extra, change.slice(0, 2000)].slice(-10) : s.extra
    const current = s.parts.length ? s.parts.join('\n\n') : posted?.text
    const facts = { ...(await gather(w, all, posted, extra)), ...(current && { current_text: current }), ...(change && { change_now: change }) }
    if (empty(facts)) return `I found no work of yours for ${period(w)}. Tell me what you did and I write it.`
    const parts = layoutWeek({ name, week: w, r: await compose(facts) })
    if (!parts.length) return 'I could not write the report. Please try once more.'
    // A new number for each draft, so the button of an older one posts nothing.
    const rev = `${w.id}.${Number(String(s.rev).split('.')[1] || 0) + 1}`
    save({ ...s, rev, extra, parts, state: 'draft' })
    await dm(`Your weekly report for ${period(w)}. ${posted ? 'It is in the channel already; the button puts this new text there.' : `The button posts it in the channel, in ${parts.length} message${parts.length > 1 ? 's' : ''}.`} Anything to change? Use the button, or just tell me here.`, null)
    for (const [i, p] of parts.entries()) await dm(p, i === parts.length - 1 ? rev : null)
    log('weekly draft', rev, parts.length); return ''
  }
  async function send() {
    const s = load()
    if (!s?.parts.length) return draft('', '')
    if (s.state === 'posted') return 'It is posted already.'
    const w = week(s.week), posted = there(await reports(), w)
    if (posted && !posted.own) return 'You already posted this report yourself, so I posted nothing.'
    // What is there already is changed, never posted twice: also after a stop in the middle.
    const ids = !posted ? [] : s.ids[0] === posted.ids[0] ? [...s.ids] : [...posted.ids]
    for (const [i, p] of s.parts.entries()) if (ids[i]) await edit(ids[i], p); else { ids.push((await post(p)).id); save({ ...s, ids }) }
    for (const id of ids.splice(s.parts.length)) await remove(id)
    save({ ...s, state: 'posted', ids }); log('weekly posted', s.rev, ids.length)
    return posted ? 'The report in the channel is updated.' : `Posted in the channel, in ${ids.length} message${ids.length > 1 ? 's' : ''}.`
  }
  return {
    state: () => (cfg ? load() || { state: 'none' } : null),
    period: () => { const s = load(); return s ? period(week(s.week)) : '' },
    /** What it would write for a week; changes nothing. */
    async preview(day = '') {
      const w = week(day), all = await reports(), facts = await gather(w, all, there(all, w), [])
      return empty(facts) ? [] : layoutWeek({ name, week: w, r: await compose(facts) })
    },
    /** word: draft, change or post. day: any day of the wanted week. Returns what to tell them; '' when they got a draft. */
    say: (word, text = '', day = '') => inLine(async () => {
      if (!cfg) return 'The weekly report is not set up.'
      return word === 'post' ? send() : draft(day, text)
    }),
  }
}
