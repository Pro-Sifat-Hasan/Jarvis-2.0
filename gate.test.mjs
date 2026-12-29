// node --test
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGate } from './gate.mjs'
import { pcmForDiscord, mix } from './sound.mjs'

const at = (o = {}) => { const c = { t: 1e6 }; return [createGate({ name: 'Jarvis', now: () => c.t, ...o }), c] }
test('silent when nobody called it', () => { const [g] = at(); g.heard('kalke meeting koytay?'); assert.equal(g.open(), false) })
for (const s of ['Jarvis, ki obostha', 'hey jarvis', 'জার্ভিস, বলেন', 'জারভিস শুনেন', 'জার্ভিশ']) test(`hears its name: ${s}`, () => { const [g] = at(); assert.ok(g.heard(s)); assert.ok(g.open()) })
for (const s of ['service ta bondho', 'সার্ভিস চার্জ কত', 'nervous lagche', 'জরিপ করবো', 'harvest']) test(`not its name: ${s}`, () => { const [g] = at(); assert.equal(g.heard(s), false) })
test('the name in two pieces', () => { const [g] = at(); g.heard('Jar'); assert.ok(g.heard('vis')) })
test('one call opens one turn', () => { const [g] = at(); g.heard('Jarvis'); assert.ok(g.open()); g.done(); assert.equal(g.open(), false) })
test('going on right after it spoke, not later', () => { const [g, c] = at(); g.spoke(c.t + 5000); c.t += 15_000; assert.ok(g.open()); g.done(); c.t += 20_000; assert.equal(g.open(), false) })
test('somebody else talking right after it spoke is not for it', () => { const [g, c] = at(); g.speaker('a'); g.heard('Jarvis'); g.open(); g.done(); g.spoke(c.t); g.speaker('b'); assert.equal(g.open(), false); g.speaker('a'); assert.ok(g.open()) })
test('a look-up result may be told once', () => { const [g] = at(); g.result(); assert.ok(g.open()); g.done(); assert.equal(g.open(), false) })
test('another bot name', () => { const [g] = at({ name: 'Max' }); assert.ok(g.heard('hi max')) })

test('24 kHz mono becomes 48 kHz stereo', () => {
  const b = pcmForDiscord(Buffer.from(Int16Array.from([0, 100]).buffer))
  assert.deepEqual([...new Int16Array(b.buffer, b.byteOffset, b.length / 2)], [0, 0, 50, 50, 100, 100, 100, 100])
})
test('mix adds voices, clips, and fills with silence', () => assert.deepEqual([...mix([[Int16Array.from([1, 30000])], [Int16Array.from([2, 30000, 5])]], 4)], [3, 32767, 5, 0]))
test('mix keeps what is left for the next round', () => { const q = [Int16Array.from([1, 2, 3])]; mix([q], 2); assert.deepEqual([...mix([q], 2)], [3, 0]) })
