// Written notes of past calls, one file per call on this PC (only when config.call.keepMeetings is on).
// Somebody gets to hear about a call only when they were in it; the owner may ask about all.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOM = 200_000 // characters of full notes in one answer; older calls then only with their summary

export function createMeetings({ dir, keepDays = 180, now = Date.now }) {
  const file = id => join(dir, `${id}.json`)
  const read = f => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')) } catch { return null } }
  const all = () => { try { return readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).map(read).filter(Boolean).sort((a, b) => b.started - a.started) } catch { return [] } }
  const when = x => new Date(x).toString().slice(0, 21)
  return {
    /** people: { id: name } of everybody who was in the call. Written whole or not at all. */
    save(m) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(file(m.id) + '.tmp', JSON.stringify(m, null, 1)); renameSync(file(m.id) + '.tmp', file(m.id))
    },
    /** Calls older than keepDays are deleted; 0 keeps them. */
    tidy() { if (keepDays) for (const m of all()) if (now() - m.started > keepDays * 86_400_000) rmSync(file(m.id), { force: true }) },
    /** The calls with others this person was in between two moments: only when, where and how many, not what was said. */
    of(person, from, to) { return all().filter(m => m.started >= from && m.started < to && Object.hasOwn(m.people, person) && Object.keys(m.people).length > 1).map(m => ({ at: new Date(m.started).toTimeString().slice(0, 5), channel: m.channel, people: Object.keys(m.people).length })) },
    /** What this person may know, newest first, as text. except: the call that is going on. '' when there is nothing. */
    about(person, { owner = false, except, room = ROOM } = {}) {
      return all().filter(m => m.id !== except && (owner || Object.hasOwn(m.people, person))).slice(0, 200).map(m => {
        const full = m.notes.length <= room; if (full) room -= m.notes.length
        return `## ${when(m.started)}, #${m.channel}, with ${Object.values(m.people).join(', ')}\n${m.summary ? `Summary: ${m.summary}\n` : ''}${full ? `Everything said:\n${m.notes}` : m.summary ? '' : m.notes.slice(0, 1500)}`
      }).join('\n\n')
    },
  }
}
