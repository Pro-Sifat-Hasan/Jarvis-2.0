import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createWeekly, layoutWeek, pack, period, reportsIn, weekOf } from '../src/work/weekly.mjs'

const at = (d, h = 10, m = 0) => new Date(2026, 11, d, h, m).getTime() // 1 January 2027 is a Friday
const report = (o = {}) => ({ goals: ['Goal.'], done: [{ group: 'CRM', points: ['Added export.'] }], obstacles: [], plan: ['Test it.'], focus: 'This week.', ...o })
function setup({ t = at(33), channel = [], answer = report, found = true } = {}) {
  const s = { t, dms: [], channel, facts: [], stopAfter: Infinity, dir: mkdtempSync(join(tmpdir(), 'weekly-')) }
  const say = (id, content, author = 'bot') => ({ id, content, author: { id: author }, timestamp: new Date(s.t).toISOString() })
  s.up = createWeekly({ dir: s.dir, cfg: { channel: 'c' }, name: 'Ann', who: () => ({ owner: 'ann', me: 'bot' }), now: () => s.t,
    work: async () => (found ? [{ repo: 'me/app', commits: [{ at: at(25), what: 'old' }, { at: at(28), what: 'new' }, { at: at(33, 9), what: 'next week' }], pull_requests: [] }] : []),
    compose: async f => { s.facts.push(f); return answer(f) }, dm: async (text, rev) => { s.dms.push([text, rev]) }, recent: async () => s.channel,
    post: async c => { if (s.channel.length >= s.stopAfter) throw new Error('offline'); const m = say(`m${s.channel.length + 1}`, c); s.channel.push(m); return m },
    edit: async (id, c) => { s.channel.find(m => m.id === id).content = c }, remove: async id => { s.channel = s.channel.filter(m => m.id !== id) } })
  return s
}
const long = n => () => report({ done: Array.from({ length: n }, (_, i) => ({ group: `G${i}`, points: Array.from({ length: 8 }, (_, k) => `Added ${i}-${k} ${'x'.repeat(150)}`) })) })

test('weekly: the right week and how it is written', () => {
  const p = (t, o) => period(weekOf(t, o))
  assert.equal(p(at(33)), 'December 26, 2026 – January 1, 2027'); assert.equal(p(at(32)), 'December 26, 2026 – January 1, 2027')
  assert.equal(p(at(25)), 'December 19–25, 2026'); assert.equal(p(at(28)), 'December 19–25, 2026'); assert.equal(p(at(30)), 'December 26, 2026 – January 1, 2027')
  assert.equal(p(at(33), { day: '2026-12-02' }), 'November 28 – December 4, 2026'); assert.equal(p(at(33), { day: '2027-01-02' }), 'January 2–8, 2027')
})
test('weekly: every message fits, nothing is lost, and a section stays whole when it can', () => {
  const r = long(5)(), parts = layoutWeek({ name: 'Ann', week: weekOf(at(33)), r }), all = parts.join('\n')
  assert.ok(parts.length > 2); assert.ok(parts.every(x => x.length <= 1900))
  for (const g of r.done) for (const x of g.points) assert.ok(all.includes(`- ${x}`))
  assert.match(all, /## 1\.[\s\S]*## 2\.[\s\S]*## 3\.[\s\S]*No major blockers[\s\S]*## 4\.[\s\S]*## 5\./)
  assert.deepEqual(pack(['a'.repeat(6), 'b'.repeat(6)], 10), ['aaaaaa', 'bbbbbb']); assert.deepEqual(pack(['aaaa\nbbbb\ncccc'], 9), ['aaaa\nbbbb', 'cccc'])
})
test('weekly: draft, change, then exactly that text once', async () => {
  const s = setup({ answer: f => report({ plan: ['Test it.', ...f.owner_added] }) })
  assert.equal(await s.up.say('draft'), ''); assert.equal(s.channel.length, 0)
  assert.deepEqual(s.facts[0].work[0].commits.map(c => c.what), ['new'])
  const first = s.dms.at(-1)[1]; assert.equal(await s.up.say('change', 'Call Bob.'), ''); assert.notEqual(s.dms.at(-1)[1], first)
  assert.match(s.facts[1].current_text, /Test it/); assert.equal(s.facts[1].change_now, 'Call Bob.')
  assert.match(await s.up.say('post'), /Posted/); assert.equal(s.channel[0].content, s.dms.at(-1)[0]); assert.match(s.channel[0].content, /Call Bob/)
  assert.match(await s.up.say('post'), /already/); assert.match(await s.up.say('draft'), /already in the channel/); assert.equal(s.channel.length, 1)
})
test('weekly: a stop in the middle goes on without posting a part twice', async () => {
  const s = setup({ answer: long(5) }); await s.up.say('draft'); const want = s.dms.slice(1).map(x => x[0])
  s.stopAfter = 2; await assert.rejects(s.up.say('post'), /offline/); s.stopAfter = Infinity
  const chat = [{ id: 'x', author: { id: 'bob' }, content: 'nice', timestamp: new Date(s.t).toISOString() }, { id: 'y', author: { id: 'bot' }, content: 'Thanks!', timestamp: new Date(s.t).toISOString() }]
  s.channel.push(...chat); await s.up.say('post') // the chat in between stays as it is
  assert.deepEqual(s.channel.filter(m => !['x', 'y'].includes(m.id)).map(m => m.content), want); assert.equal(s.channel.find(m => m.id === 'y').content, 'Thanks!')
})
test('weekly: a posted report is changed in place after a new draft, also when it gets shorter', async () => {
  let n = 5; const s = setup({ answer: () => long(n)() }); await s.up.say('draft'); await s.up.say('post'); const before = s.channel.length
  n = 1; assert.equal(await s.up.say('change', 'shorter'), ''); assert.equal(s.channel.length, before)
  assert.match(await s.up.say('post'), /updated/); assert.ok(s.channel.length < before)
})
test('weekly: never over a report the owner wrote, and no report from nothing', async () => {
  const own = { id: '1', author: { id: 'ann' }, timestamp: new Date(at(32)).toISOString(), content: '# Weekly Work Report\n**Period: December 26, 2026 – January 1, 2027**' }
  const s = setup({ channel: [own] }); assert.match(await s.up.say('draft'), /yourself/); assert.match(await s.up.say('change', 'x'), /cannot change/); assert.equal(s.dms.length, 0)
  const late = setup(); await late.up.say('draft'); late.channel.push(own); assert.match(await late.up.say('post'), /posted nothing/); assert.equal(late.channel.length, 1)
  assert.match(await setup({ found: false }).up.say('draft'), /no work/)
})
test('weekly: finds whole reports of the right person in the channel', () => {
  const m = (id, who, min, content) => ({ id, author: { id: who }, timestamp: new Date(at(25, 13, min)).toISOString(), content })
  const r = reportsIn([m('1', 'ann', 0, '# Weekly Work Report\nx'), m('2', 'bob', 1, 'nice'), m('3', 'ann', 1, 'more'), m('4', 'ann', 30, 'lunch?'), m('5', 'bot', 31, '# Weekly Work Report: Ann\ny'), m('6', 'bot', 32, '# Weekly Work Report: Eve'), m('7', 'bot', 33, 'z')], { owner: 'ann', me: 'bot', name: 'Ann' })
  assert.deepEqual(r.map(x => [x.ids.join(), x.own]), [['1,3', false], ['5', true]])
})
