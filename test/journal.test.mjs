import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createJournal } from '../src/brain/journal.mjs'

const make = o => createJournal({ dir: mkdtempSync(join(tmpdir(), 'journal-')), botName: 'Bot', ...o })
const OPEN = { scope: 'open', place: '#general', channel: 'c1', who: 'Ann', whoId: 'ann', said: 'please check the export', reply: 'the export works' }

test('a call knows what was asked in an open channel, and the chat knows what was asked in a call', () => {
  const j = make()
  j.add(OPEN)
  j.add({ scope: 'call', place: 'voice call', channel: 'v1', who: 'Ann', whoId: 'ann', said: 'remind me of the logo', reply: 'yes', people: ['ann', 'bob'] })
  assert.match(j.view({ asker: '', channel: '' }), /export works/)
  assert.match(j.view({ asker: 'ann', channel: 'c2' }), /logo/)
})
test('what is private stays where it was said', () => {
  const j = make()
  j.add({ ...OPEN, scope: 'owner', place: 'private chat', channel: 'dm', said: 'my exam is on Monday' })
  j.add({ ...OPEN, scope: 'private:p1', channel: 'p1', said: 'the salary list' })
  j.add({ ...OPEN, scope: 'call', channel: 'v1', said: 'call secret', people: ['ann'] })
  assert.equal(j.view({ asker: 'eve', channel: 'c1' }), '')
  assert.equal(j.view({ asker: '', channel: '' }), '')
  assert.match(j.view({ asker: 'eve', channel: 'p1' }), /salary/)
  assert.doesNotMatch(j.view({ asker: 'ann', channel: 'p1' }), /exam/)
  assert.match(j.view({ asker: 'own', channel: 'dm', ownerAlone: true }), /exam[\s\S]*salary[\s\S]*call secret/)
})
test('messages the bot sees anyway are not repeated', () => {
  let t = 1000
  const j = make({ now: () => t })
  j.add(OPEN); t = 2000; j.add({ ...OPEN, said: 'newer' })
  const v = j.view({ asker: 'ann', channel: 'c1', since: 1500 })
  assert.match(v, /export/); assert.doesNotMatch(v, /newer/)
})
test('a long memory is summarised, each part on its own', async () => {
  const seen = [], j = make({ compactAt: 2000, summarise: async (before, talk) => { seen.push(talk); return `sum(${before})` } })
  await j.add({ ...OPEN, scope: 'owner', channel: 'dm', said: 'private thing' })
  for (let i = 0; i < 12; i++) await j.add({ ...OPEN, said: `${i} ${'x'.repeat(200)}` })
  assert.ok(seen.length); assert.ok(seen.every(t => !t.includes('private thing')))
  const v = j.view({ asker: 'ann', channel: 'c2' })
  assert.match(v, /^Earlier: sum\(/); assert.doesNotMatch(v, /: 0 xxx/); assert.match(v, /: 11 xxx/)
})
test('nothing is lost when the summary fails', async () => {
  const j = make({ compactAt: 300, summarise: async () => { throw new Error('busy') } })
  for (let i = 0; i < 4; i++) await j.add({ ...OPEN, said: `${i} ${'x'.repeat(150)}` })
  assert.match(j.view({ asker: 'a', channel: 'z' }), /: 0 xxx/)
})
