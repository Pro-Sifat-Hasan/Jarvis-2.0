import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createActions, createKinds } from '../src/hands/actions.mjs'

function setup({ isPrivate = true, auto = [], pr = {}, isProtected } = {}) {
  const calls = [], asked = []
  const gh = async a => { calls.push(a.join(' ')); return a[1] === 'view' ? JSON.stringify({ title: 't', state: 'OPEN', baseRefName: 'main', headRefName: 'x', headRefOid: 'abc', mergeable: 'MERGEABLE', statusCheckRollup: [{ conclusion: 'SUCCESS' }], ...pr }) : 'https://github.com/x' }
  const repoInfo = async () => ({ isPrivate, canPush: true }), sent = []
  let t = 1e12
  const kinds = createKinds({ gh, repoInfo, whatsapp: async (r, m) => { sent.push([r, m]) }, isProtected })
  const actions = createActions({ dir: mkdtempSync(join(tmpdir(), 'actions-')), kinds, auto, repoInfo, ask: async (id, text) => { asked.push([id, text]) }, now: () => t })
  return { actions, calls, asked, sent, later: ms => { t += ms } }
}
const ISSUE = { repo: 'me/app', title: 'Bug', body: 'It breaks' }, WA = { recipient: '8801700000000@s.whatsapp.net', name: 'Ann', message: 'Hello' }

test('nothing happens before the button, and one press runs it once', async () => {
  const s = setup()
  assert.match(await s.actions.propose('whatsapp_send', WA), /NOT done/)
  assert.equal(s.sent.length, 0); assert.match(s.asked[0][1], /Ann[\s\S]*Hello/)
  const r = await Promise.all([s.actions.decide(s.asked[0][0], true), s.actions.decide(s.asked[0][0], true)])
  assert.equal(r.filter(x => x.ok).length, 1); assert.deepEqual(s.sent, [[WA.recipient, 'Hello']])
})
test('cancel and old buttons do nothing', async () => {
  const s = setup()
  await s.actions.propose('whatsapp_send', WA); assert.ok((await s.actions.decide(s.asked[0][0], false)).cancelled)
  await s.actions.propose('whatsapp_send', WA); s.later(2 * 86_400_000)
  assert.equal((await s.actions.decide(s.asked[1][0], true)).ok, false)
  assert.equal((await s.actions.decide('../../x', true)).ok, false); assert.equal(s.sent.length, 0)
})
test('without asking only when allowed, in a private repository, and nothing foreign was read', async () => {
  const free = setup({ auto: ['issue_create'] })
  assert.match(await free.actions.propose('issue_create', ISSUE), /^Done/); assert.equal(free.asked.length, 0)
  assert.match(await free.actions.propose('issue_create', ISSUE, { guarded: true }), /NOT done/)
  const open = setup({ auto: ['issue_create'], isPrivate: false })
  assert.match(await open.actions.propose('issue_create', ISSUE), /NOT done/); assert.equal(open.calls.length, 0)
})
test('messages and merges always ask, also when somebody put them in the free list', async () => {
  const s = setup({ auto: ['whatsapp_send', 'pr_merge'] })
  await s.actions.propose('whatsapp_send', WA); await s.actions.propose('pr_merge', { repo: 'me/app', number: 3 })
  assert.equal(s.asked.length, 2); assert.equal(s.sent.length, 0); assert.ok(!s.calls.some(c => c.startsWith('pr merge')))
})
test('a merge needs passed checks and the same commit, and never goes to the live branch', async () => {
  const bad = setup({ pr: { statusCheckRollup: [{ conclusion: 'FAILURE' }] } })
  await bad.actions.propose('pr_merge', { repo: 'me/app', number: 3 })
  assert.match((await bad.actions.decide(bad.asked[0][0], true)).text, /check/)
  const live = setup({ isProtected: (r, b) => r === 'me/app' && b === 'main' })
  assert.match(await live.actions.propose('pr_merge', { repo: 'me/app', number: 3 }), /live branch/)
  const good = setup(); await good.actions.propose('pr_merge', { repo: 'me/app', number: 3 })
  assert.ok((await good.actions.decide(good.asked[0][0], true)).ok); assert.ok(good.calls.at(-1).includes('--match-head-commit abc'))
})
test('unknown kinds, broken input and secrets are refused', async () => {
  const s = setup()
  assert.match(await s.actions.propose('repo_delete', {}), /no action/); assert.match(await s.actions.propose('constructor', {}), /no action/)
  assert.match(await s.actions.propose('issue_create', { ...ISSUE, repo: '--help' }), /Not possible/)
  assert.match(await s.actions.propose('issue_create', { ...ISSUE, body: 'password: hunter2' }), /password/)
  assert.match(await s.actions.propose('workflow_run', { repo: 'me/app', workflow: 'x.yml', ref: '--force' }), /Not possible/)
  assert.equal(s.asked.length, 0)
})
