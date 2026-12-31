import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createNotes } from '../src/brain/notes.mjs'
import { readableByAll } from '../src/discord/places.mjs'
import { refuseRead } from '../src/hands/github.mjs'
import { createUsage } from '../src/usage.mjs'
import { buildIn } from '../src/work/blocks.mjs'

test('GitHub reading cannot change anything or reach secrets', () => {
  for (const a of [['repo', 'list'], ['pr', 'view', '3', '--repo=a/b', '--json', 'title'], ['api', 'repos/a/b/contents/x', '--jq', '.content'], ['run', 'view', '1', '--log-failed']]) assert.equal(refuseRead(a), '', a.join(' '))
  for (const a of [['repo', 'delete', 'x'], ['pr', 'merge', '3'], ['auth', 'token'], ['api', 'user', '-X', 'POST'], ['api', 'user', '-XPOST'], ['api', 'user', '--method=POST'], ['api', 'user', '-fa=1'], ['api', 'graphql'], ['api', '/graphql'],
    ['api', 'repos/a/b/actions/secrets'], ['api', 'user/keys'], ['api', 'user', '--jq', '$ENV'], ['api', 'user', '--jq=env.X'], ['api', 'https://evil.example/x'], ['api', '--jq', 'x', 'user'], ['pr', 'list', '--web'], ['pr', 'list\n'], []]) assert.notEqual(refuseRead(a), '', a.join(' '))
})
test('notes: one exact change, inside the folder only, saved in git', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'notes-')), bare = mkdtempSync(join(tmpdir(), 'bare-')), out = mkdtempSync(join(tmpdir(), 'out-')), git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' })
  execFileSync('git', ['init', '-q', '--bare', bare]); git('init', '-q'); git('config', 'user.email', 'a@b.c'); git('config', 'user.name', 'A'); git('config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'Me.md'), 'Role: junior\r\nCity: X\r\n'); git('add', '-A'); git('commit', '-qm', 'x'); git('remote', 'add', 'origin', bare); git('push', '-qu', 'origin', 'HEAD')
  const n = createNotes({ path: dir })
  assert.equal(await n.change({ note: 'Me.md', find: 'junior', replace: 'senior', why: 'promotion' }), 'Saved and backed up.')
  assert.equal(readFileSync(join(dir, 'Me.md'), 'utf8'), 'Role: senior\r\nCity: X\r\n'); assert.match(git('log', '-1', '--format=%s'), /promotion/)
  symlinkSync(out, join(dir, 'link'), 'junction'); mkdirSync(join(dir, '.obsidian'))
  for (const c of [{ note: '../x.md', content: 'a' }, { note: 'link/x.md', content: 'a' }, { note: '.obsidian/x.md', content: 'a' }, { note: 'x.txt', content: 'a' }, { note: 'Me.md', content: 'a' }, { note: 'Me.md', find: 'nope', replace: 'a' }, { note: 'Me.md', find: ':', replace: 'a' }, { note: 'Me.md', append: 'password: abc' }]) assert.throws(() => n.check(c), JSON.stringify(c))
})
test('a channel counts as open only when everybody can read it', () => {
  const V = 1024n, g = 'g'
  assert.equal(readableByAll({ type: 0 }, g, V), true); assert.equal(readableByAll({ type: 0 }, g, 0n), false)
  const closed = { type: 0, permission_overwrites: [{ id: g, deny: '1024', allow: '0' }] }
  assert.equal(readableByAll(closed, g, V), false); assert.equal(readableByAll({ type: 11 }, g, V, closed), false)
  assert.equal(readableByAll({ type: 11 }, g, V, null), false); assert.equal(readableByAll({ type: 12 }, g, V, { type: 0 }), false)
})
test('another repository only when it is allowed', () => {
  const t = '[[BUILD\nTitle: Fix it\nRepo: me/other\nIssue: 12\nSpec: do this\nand that\n]]'
  assert.deepEqual(buildIn(t, { may: true, repos: true }), { title: 'Fix it', spec: 'do this\nand that', repo: 'me/other', issue: 12 })
  assert.equal(buildIn(t, { may: true }), null); assert.equal(buildIn(t, { may: false, repos: true }), null)
  assert.deepEqual(buildIn('[[BUILD\nTitle: A\nSpec: b\n]]', { may: true }), { title: 'A', spec: 'b' })
})
test('the meter adds up a day and knows its limit', () => {
  let t = new Date(2027, 0, 5, 12).getTime()
  const u = createUsage({ dir: mkdtempSync(join(tmpdir(), 'usage-')), dailyUsd: 1, now: () => t }), r = usd => ({ usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 5 }, total_cost_usd: usd })
  u.add('answers', 'm', r(0.5)); assert.equal(u.today().near, false); u.add('calls', 'm', r(0.35)); assert.equal(u.today().near, true); assert.equal(u.today().over, false)
  u.add('calls', 'm', r(0.2)); assert.equal(u.today().over, true); assert.match(u.report(), /3 calls, 315 tokens/)
  t += 86_400_000; assert.equal(u.today().over, false); assert.match(u.report(), /Last 7 days:\*\* 3 calls/)
})
