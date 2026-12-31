// What the bot still owes an answer after it was offline. Kept in <dataDir>/inbox.json:
// the time up to which everything was read, and the messages it already dealt with.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DATA } from '../config.mjs'

const FILE = join(DATA, 'inbox.json')
let box = { upTo: 0, done: [] }
try { if (existsSync(FILE)) box = { ...box, ...JSON.parse(readFileSync(FILE, 'utf8')) } } catch { renameSync(FILE, FILE + '.bad') }
const save = () => { writeFileSync(FILE + '.tmp', JSON.stringify(box)); renameSync(FILE + '.tmp', FILE) }

export const readUpTo = () => box.upTo
export const setReadUpTo = t => { if (t > box.upTo) { box.upTo = t; save() } }
export const markDone = ids => { box.again = (box.again || []).filter(id => !ids.includes(id)); box.done = [...new Set([...box.done, ...ids])].slice(-2000); save() }
export const isDone = id => box.done.includes(id)

/** The Discord id a message sent at this time would have. */
export const idAt = ms => String(BigInt(Math.max(0, Math.floor(ms) - 1420070400000)) << 22n)

/**
 * One channel's messages, oldest first -> what is still unanswered, one group per person.
 * ways: me, done(id), tagged(m), toOthers(m), command(m), known(m), listens(m), burst (ms)
 */
export function unanswered(messages, ways) {
  const at = m => Date.parse(m.timestamp), near = (x, y) => x && y && x.author.id === y.author.id && Math.abs(at(x) - at(y)) < ways.burst
  const closed = new Set(messages.filter(m => ways.done(m.id) || m.reactions?.some(r => r.me)).map(m => m.id))
  for (const m of messages) if (m.author.id === ways.me && m.message_reference?.message_id) closed.add(m.message_reference.message_id)
  // A reply points at the last of several messages in a row: the ones just before it are answered too.
  for (let i = messages.length - 1; i > 0; i--) if (closed.has(messages[i].id) && near(messages[i - 1], messages[i])) closed.add(messages[i - 1].id)

  for (const id of box.again || []) closed.delete(id) // to be answered again: ids put there by hand while the bot was stopped
  const open = messages.filter(m => !m.author.bot && !m.webhook_id && !closed.has(m.id)), groups = []
  for (const person of new Set(open.map(m => m.author.id))) {
    const theirs = open.filter(m => m.author.id === person && !ways.command(m))
    const called = theirs.filter(ways.tagged), free = theirs.filter(m => !ways.tagged(m) && !ways.toOthers(m))
    const known = free.filter(ways.known)
    if (called.length || known.length) {
      const list = new Set([...called, ...known])
      // The rest of the same thought, written around the tag.
      for (const row of [messages, [...messages].reverse()]) row.forEach((m, i) => { if (free.includes(m) && list.has(row[i - 1]) && near(row[i - 1], m)) list.add(m) })
      groups.push({ tagged: called.length > 0, listening: false, messages: theirs.filter(m => list.has(m)) })
    } else {
      const heard = free.filter(ways.listens).slice(-10)
      if (heard.length) groups.push({ tagged: false, listening: true, messages: heard })
    }
  }
  return groups
}
