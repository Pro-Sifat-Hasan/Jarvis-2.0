// One memory for every place. What people say to the bot and what it answers, in chats, private
// messages and calls, goes in here, so it knows in a call what was asked in a channel and the other way round.
//
// Who gets to hear it is decided here, not by the AI: "open" (a channel everybody on the server can read) is for all;
// a private channel only for that channel; the owner's private chat only for the owner alone; a call for who was in it.
// When a part grows too long, its older half is summarised (compact) and only the summary stays.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const cut = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s }

export function createJournal({ dir, botName = 'the bot', summarise = null, compactAt = 24_000, keepDays = 30, now = Date.now, log = () => {} }) {
  const FILE = join(dir, 'journal.json')
  let data = { items: [], summaries: {} }, busy = false
  try { if (existsSync(FILE)) data = JSON.parse(readFileSync(FILE, 'utf8')) } catch { renameSync(FILE, `${FILE}.bad`) }
  const save = () => { writeFileSync(`${FILE}.tmp`, JSON.stringify(data)); renameSync(`${FILE}.tmp`, FILE) }
  const when = t => new Date(t).toString().slice(4, 21)
  const show = x => `[${when(x.at)}, ${x.place}] ${x.who}: ${x.said}${x.reply ? `\n  ${botName}: ${x.reply}` : ''}`
  /** May this be used in an answer to this person, here? */
  const mayKnow = (scope, people, { asker, channel, ownerAlone }) => ownerAlone || scope === 'open' || (scope === 'call' ? Boolean(people?.includes(asker)) : scope !== 'owner' && scope === `private:${channel}`)

  async function compact(scope) {
    const list = data.items.filter(x => x.scope === scope), size = list.reduce((n, x) => n + show(x).length, 0)
    if (busy || size < compactAt) return false
    const old = list.slice(0, Math.ceil(list.length / 2)), gone = new Set(old)
    // What was said in calls has its own notes (meetings.mjs), and each has other listeners: no common summary.
    if (scope !== 'call' && summarise) {
      busy = true
      try { data.summaries[scope] = cut(await summarise(data.summaries[scope] || '', old.map(show).join('\n')), 5000) } catch (e) { log('memory not summarised:', e.message.slice(0, 120)); return false } finally { busy = false }
    }
    data.items = data.items.filter(x => !gone.has(x)); save()
    log('memory summarised', scope.split(':')[0], old.length)
    return true
  }
  return {
    /** scope: 'open' | 'owner' | 'call' | `private:${channel}`; people: who was in the call. */
    add({ scope, place, channel, who, whoId, said, reply, people }) {
      data.items = data.items.filter(x => now() - x.at < keepDays * 86_400_000)
      data.items.push({ at: now(), scope, place, channel, who, whoId, said: cut(said, 700), reply: cut(reply, 700), ...(people && { people }) })
      save()
      return compact(scope)
    },
    /** What the bot remembers for this person here, oldest first. from: { asker, channel, ownerAlone, since }: this channel's own messages after "since" are known already. */
    view(from, room = 6000) {
      const parts = Object.entries(data.summaries).filter(([s]) => mayKnow(s, null, from)).map(([s, t]) => `Earlier${s === 'open' ? '' : ' (private)'}: ${t}`)
      const lines = []
      let left = room - parts.join('\n').length
      for (const x of data.items.toReversed()) {
        if (!mayKnow(x.scope, x.people, from) || (x.channel === from.channel && x.at >= (from.since ?? Infinity))) continue
        const l = show(x)
        if ((left -= l.length) < 0) break
        lines.unshift(l)
      }
      return [...parts, ...lines].join('\n')
    },
  }
}
