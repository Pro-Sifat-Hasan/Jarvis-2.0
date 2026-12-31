import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSchedule } from '../src/work/schedule.mjs'
import { between, createStandup, layout, workSince } from '../src/work/standup.mjs'

const dir = () => mkdtempSync(join(tmpdir(), 'schedule-')), at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime() // 31 December 2026 is a Thursday

test('a task runs once each time, late after a time off, and not on other days', () => {
  let t = at(31, 10); const s = createSchedule({ dir: dir(), now: () => t })
  s.add({ task: 'a', at: '09:00' }); s.add({ task: 'b', at: '11:00', days: ['thu'] }); s.add({ task: 'c', at: '17:00', date: '2027-01-01' })
  const names = () => s.take().map(x => x.task).join()
  assert.equal(names(), '') // 09:00 was before it was added
  t = at(31, 12); assert.equal(names(), 'b'); assert.equal(names(), '')
  t = at(32, 9, 1); assert.equal(names(), 'a'); t = at(32, 11, 1); assert.equal(names(), '')
  t = at(32, 23); assert.equal(names(), 'c'); assert.equal(s.all().length, 2)
  t = at(33, 13); assert.equal(names(), '') // four hours late is too late
  for (const bad of [{ task: '', at: '09:00' }, { task: 'x', at: '9' }, { task: 'x', at: '25:00' }, { task: 'x', at: '09:00', days: ['someday'] }, { task: 'x', at: '09:00', date: '2026-01-01' }]) assert.throws(() => s.check(bad), JSON.stringify(bad))
})

const work = d => [{ repo: 'me/app', commits: [{ at: at(d, 11), what: 'feat: export' }], pull_requests: [] }]
function setup({ t = at(31, 17), found = work(31), channel = [], fail = 0 } = {}) {
  const s = { t, dms: [], channel, edits: [], facts: [], paused: false, fail }
  s.make = () => createStandup({ dir: s.dir ??= dir(), cfg: { channel: 'c' }, name: 'Ann', now: () => s.t, paused: () => s.paused, work: async () => { if (s.fail-- > 0) throw new Error('GitHub is down'); return found },
    compose: async f => { s.facts.push(f); return { today: ['Export.', ...f.owner_added], before: ['Import.'] } }, dm: async (text, buttons) => { s.dms.push([text, buttons]) }, recent: async () => s.channel,
    post: async content => { const m = { id: String(s.channel.length + 1), content }; s.channel.push(m); return m }, edit: async (id, c) => { s.edits.push([id, c]) } })
  s.up = s.make(); return s
}
test('standup: the draft first, then exactly that text, once, also after a restart', async () => {
  const s = setup()
  await s.up.tick(); assert.equal(s.dms.length, 0)
  s.t = at(31, 18); await s.up.tick(); await s.up.tick()
  assert.equal(s.dms.length, 1); assert.match(s.dms[0][0], /18:30[\s\S]*1\. Export\./); assert.equal(s.channel.length, 0)
  s.t = at(31, 18, 30); await s.make().tick(); await s.make().tick(); await s.up.tick()
  assert.equal(s.channel.length, 1); assert.ok(s.dms[0][0].endsWith(s.channel[0].content)); assert.match(s.channel[0].content, /Ann\*\*\n🗓️ \*\*Thursday, 31 December 2026/)
  assert.match(await s.up.say('change', 'Called a client'), /changed/); assert.match(s.edits[0][1], /Called a client/)
})
test('standup: change, skip and post now', async () => {
  const s = setup({ t: at(31, 18) })
  await s.up.tick(); s.t = at(31, 18, 25); assert.equal(await s.up.say('change', 'Met Bob.'), '')
  assert.match(s.dms[1][0], /18:40[\s\S]*Met Bob/); s.t = at(31, 18, 31); await s.up.tick(); assert.equal(s.channel.length, 0)
  await s.up.say('skip'); s.t = at(31, 19); await s.up.tick(); assert.equal(s.channel.length, 0)
  const p = setup(); await p.up.say('post'); assert.equal(p.channel.length, 0) // nothing was shown yet: the draft first
  await p.up.say('post'); assert.equal(p.channel.length, 1); assert.match(await p.up.say('post'), /already/); assert.equal(p.channel.length, 1)
})
test('standup: nothing on a day off, when paused, without work, or when it is there already', async () => {
  const friday = setup({ t: at(25, 19), found: work(25) }); await friday.up.tick(); assert.equal(friday.dms.length, 0)
  const off = setup({ t: at(31, 19) }); off.paused = true; await off.up.tick(); assert.equal(off.dms.length, 0)
  const none = setup({ t: at(31, 18), found: work(30) }); await none.up.tick(); none.t = at(31, 19); await none.up.tick()
  assert.equal(none.channel.length, 0); assert.equal(none.dms.length, 1); assert.match(none.dms[0][0], /found no work/)
  const there = setup({ t: at(31, 19), channel: [{ id: '9', content: '**📋 Daily Standup: Ann**\n🗓️ **Thursday, 31 December 2026**\nx' }] }); await there.up.tick(); assert.equal(there.dms.length, 0); assert.equal(there.channel.length, 1)
})
test('standup: tries again after an error, and shows a late draft before it posts', async () => {
  const s = setup({ t: at(31, 21), fail: 1 })
  await s.up.tick(); assert.equal(s.dms.length, 0); await s.up.tick(); assert.equal(s.facts.length, 0)
  s.t = at(31, 21, 6); await s.up.tick(); assert.match(s.dms[0][0], /21:21/)
  s.t = at(31, 21, 10); await s.up.tick(); assert.equal(s.channel.length, 0); s.t = at(31, 21, 22); await s.up.tick(); assert.equal(s.channel.length, 1)
})
test('standup: Saturday looks back to Thursday', async () => {
  const s = setup({ t: at(26, 18), found: [...work(26), ...work(24)] }); await s.up.tick()
  assert.match(s.facts[0].day_before, /Thursday, 24/); assert.equal(s.facts[0].work_day_before.length, 1); assert.match(s.dms[0][0], /Last workday, Thursday/)
})
test('standup: stays inside one Discord message', () => {
  const l = Array.from({ length: 12 }, () => 'x'.repeat(220)), t = layout({ name: 'Ann', day: at(31, 18), today: l, before: l, beforeTitle: 'Yesterday' })
  assert.ok(t.length <= 1950); assert.match(t, /Today's plan/)
})
test('work from GitHub: once each, without hidden repositories, keys or other people, and what is live', async () => {
  const iso = (d, h) => new Date(at(d, h)).toISOString(), c = (oid, message, h = 10) => ({ oid, message, committedDate: iso(31, h) }), hist = (...nodes) => ({ target: { history: { nodes } } })
  const repo = (nameWithOwner, o = {}) => ({ nameWithOwner, pushedAt: iso(31, 12), defaultBranchRef: { name: 'develop', ...hist(c('1', 'feat: a'), c('2', 'fix: key ghp_abcdefghijklmnop1234')) }, live: hist(c('1', 'feat: a')), pullRequests: { nodes: [] }, ...o })
  const pr = (n, login) => ({ number: n, title: `t${n}`, state: 'OPEN', createdAt: iso(31, 9), mergedAt: null, author: { login }, commits: { nodes: [{ commit: { ...c(`p${n}`, `work ${n}`), author: { user: { login } } } }] } })
  const gh = async a => JSON.stringify({ data: { viewer: a.join(' ').includes('repositories') ? { login: 'me', repositories: { nodes: [repo('me/app', { pullRequests: { nodes: [pr(1, 'me'), pr(2, 'eve')] } }), repo('me/Notes')] } } : { id: 'X' } } })
  const w = await workSince(at(30, 0), { gh, skip: ['me/notes'] })
  assert.equal(w.length, 1); assert.deepEqual(w[0].commits.map(x => x.live), [true, false, false]); assert.doesNotMatch(JSON.stringify(w), /ghp_|work 2|t2/); assert.match(JSON.stringify(w), /work 1/)
  assert.equal(between(w, at(30, 0), at(31, 0)).length, 0); assert.equal(between(w, at(31, 0), at(32, 0))[0].pull_requests[0].opened, true)
})
