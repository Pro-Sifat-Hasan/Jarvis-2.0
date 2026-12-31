import test from 'node:test'
import assert from 'node:assert/strict'
import { createTurn, withAdded } from '../src/discord/pending.mjs'

const msg = id => ({ id: String(id) })
test('a message added while thinking stops it and is answered together', () => {
  const t = createTurn(msg(1), { tagged: true }), s = t.begin()
  assert.equal(t.add(msg(2)), true)
  assert.equal(s.aborted, true)
  assert.equal(t.close(), false)
  assert.equal(t.begin().aborted, false)
  assert.equal(t.close(), true)
  assert.deepEqual(t.messages.map(m => m.id), ['1', '2'])
})
test('while it still waits in the queue nothing has to stop', () => {
  const t = createTurn(msg(1))
  for (let i = 2; i < 20; i++) assert.equal(t.add(msg(i)), true)
  t.begin(); assert.equal(t.close(), true)
})
test('after the answer went out a message gets its own', () => {
  const t = createTurn(msg(1)); t.begin(); t.close()
  assert.equal(t.add(msg(2)), false)
})
test('it does not start again for ever', () => {
  let at = 0
  const t = createTurn(msg(1), { max: 2, now: () => at }); t.begin()
  assert.equal(t.add(msg(2)), true); t.begin(); assert.equal(t.add(msg(3)), true); t.begin()
  assert.equal(t.add(msg(4)), false); assert.equal(t.close(), true)
  const u = createTurn(msg(1), { maxMs: 1000, now: () => at }); u.begin(); at = 1001
  assert.equal(u.add(msg(2)), false)
})
test('a tag in the second message counts for all of it', () => {
  const t = createTurn(msg(1), { listening: true }); t.add(msg(2), true)
  assert.equal(t.tagged, true); assert.equal(t.listening, false)
})
test('what others wrote in between stays in the conversation', () => {
  const r = withAdded([1, 2, 3, 4, 5].map(msg), [msg(2)], [msg(2), msg(4)])
  assert.deepEqual(r.said.map(m => m.id), ['2', '4'])
  assert.deepEqual(r.earlier.map(m => m.id), ['1', '3'])
})
