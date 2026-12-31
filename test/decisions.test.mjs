import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDecisions, decisionsIn } from '../src/work/decisions.mjs'

const from = { channel: 'c', guild: 'g', message: 'm', who: 'Rana', whoId: '5', where: 'plans' }
const fresh = () => { const c = { t: 1e12 }, dir = mkdtempSync(join(tmpdir(), 'dec-')); return { c, dir, d: createDecisions({ dir, now: () => c.t }) } }
test('a note waits until it is answered, and survives a restart', () => {
  const { c, dir, d } = fresh(); d.add('Wants: x', from, 'dm1'); d.add('Wants: y', { ...from, channel: 'other' }, 'dm2')
  const again = createDecisions({ dir, now: () => c.t }); assert.deepEqual(again.waiting().map(x => x.number), [1, 2]); assert.equal(again.find(1).message, 'm')
  assert.deepEqual(again.decided('c'), []); again.decide(1, 'yes'); assert.equal(again.decided('c')[0].answer, 'yes'); assert.deepEqual(again.decided('other'), [])
})
test('a decision can be changed for some days, then it is closed', () => { const { c, d } = fresh(); d.add('n', from, 'x'); d.decide(1, 'yes'); assert.equal(d.waiting().length, 1); d.decide(1, 'no'); assert.equal(d.decided('c')[0].answer, 'no'); c.t += 4 * 86_400_000; assert.equal(d.waiting().length, 0); assert.equal(d.decided('c').length, 1) })
test('an unknown number changes nothing', () => assert.equal(fresh().d.decide(9, 'yes'), null))
test('a broken file does not stop the bot', () => { const dir = mkdtempSync(join(tmpdir(), 'dec-')); writeFileSync(join(dir, 'decisions.json'), '{oops'); assert.deepEqual(createDecisions({ dir }).waiting(), []) })
test('reads one or more decisions', () => { assert.deepEqual(decisionsIn('[[DECISION 3: Approved. Start now.]]\n[[DECISION #4\nNot now.]]'), [{ number: 3, answer: 'Approved. Start now.' }, { number: 4, answer: 'Not now.' }]); assert.deepEqual(decisionsIn('ok'), []) })
