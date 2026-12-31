import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createProjectMemory } from '../src/brain/memory.mjs'
import { ogg, samplesOf, voiceMessage, waveform } from '../src/voice/speak.mjs'
import { createActivity } from '../src/work/activity.mjs'
import { tasksIn, voiceIn } from '../src/work/blocks.mjs'

const dir = () => mkdtempSync(join(tmpdir(), 'work-'))
const OWNER = { asker: 'own', owner: true, channel: 'c9', alone: false }

test('running work is known in every channel, before there is a pull request', () => {
  let t = 1e12; const d = dir(), a = createActivity({ dir: d, now: () => t })
  const id = a.add({ kind: 'development', title: 'MCP', details: 'the whole wish', who: 'Ann', whoId: 'ann', channel: 'c1', state: 'waiting' })
  assert.equal(a.view(OWNER).working_now[0].state, 'waiting for its turn')
  t += 60_000; a.step(id, 'reading mcp.go'); t += 5 * 60_000
  const w = a.view(OWNER).working_now[0]; assert.equal(w.state, 'running now'); assert.equal(w.since, '5 minutes ago'); assert.equal(w.doing, 'reading mcp.go')
  assert.equal(a.view({ asker: 'bob', channel: 'c2' }).working_now.length, 0); assert.equal(a.view({ asker: 'ann', channel: 'c2' }).working_now.length, 1)
  a.end(id, 'failed', 'too much'); a.end(id, 'done', 'late'); a.step(id, 'x')
  const f = a.view(OWNER).finished_lately[0]; assert.equal(f.state, 'failed'); assert.equal(f.original_request, 'the whole wish'); assert.equal(a.view(OWNER).working_now.length, 0)
})
test('private work shows only when the owner is alone; a restart marks what was cut off', () => {
  const d = dir(), a = createActivity({ dir: d }); a.add({ kind: 'task', title: 'WhatsApp', who: 'Own', whoId: 'own', channel: 'dm', private: true })
  assert.equal(a.view(OWNER).working_now.length, 0); assert.equal(a.view({ ...OWNER, alone: true }).working_now.length, 1); assert.equal(a.view({ asker: 'eve', channel: 'dm', alone: true }).working_now.length, 0)
  const b = createActivity({ dir: d }); assert.equal(b.cutOff().length, 1); assert.equal(b.cutOff().length, 0); assert.equal(b.view({ ...OWNER, alone: true }).finished_lately[0].state, 'interrupted')
})
test('own memory: a folder for each project, private notes only alone, no secrets, no way out', () => {
  const d = dir(), m = createProjectMemory({ dir: d, main: 'me/app' })
  m.save({ project: 'me/app', topic: 'Lead Desk filters', text: 'They live in the index table.' }); m.save({ project: 'app', topic: 'Plan', text: 'Move to the cloud in March.', secret: true })
  assert.deepEqual(readdirSync(join(d, 'memory')), ['app'])
  assert.match(m.index(), /app \/ lead-desk-filters: They live/); assert.doesNotMatch(m.index(), /cloud/); assert.match(m.index({ alone: true }), /plan \(private\)/)
  assert.match(m.read({ project: 'app', topic: 'plan' }), /no such note/); assert.match(m.read({ project: 'app', topic: 'Plan', alone: true }), /March/); assert.doesNotMatch(m.all(''), /cloud/); assert.match(m.all(''), /index table/)
  assert.match(m.save({ project: 'app', topic: 'x', text: 'password: hunter2222' }), /Not saved/)
  m.save({ project: '../../..', topic: '../../evil', text: 'inside anyway' }); assert.ok(readdirSync(join(d, 'memory')).every(n => /^[\w-]+$/.test(n))); assert.deepEqual(readdirSync(d), ['memory'])
  m.save({ project: 'app', topic: 'বাংলা নোট', text: 'ঠিক আছে' }); assert.match(m.read({ project: 'app', topic: 'বাংলা নোট' }), /ঠিক/)
  assert.equal(m.forget({ project: 'app', topic: 'plan' }), 'Forgotten.'); assert.doesNotMatch(m.index({ alone: true }), /plan/)
})
test('blocks: several tasks side by side, and a voice message', () => {
  const t = 'On it.\n[[TASK\nTitle: A\nTask: do [x] now\nand more\n]]\n[[TASK\nTitle: B\nTask: b\n]]'
  assert.deepEqual(tasksIn(t), [{ title: 'A', task: 'do [x] now\nand more' }, { title: 'B', task: 'b' }]); assert.equal(tasksIn('nothing').length, 0)
  assert.equal(voiceIn('[[VOICE: জি, হয়ে গেছে।]]'), 'জি, হয়ে গেছে।'); assert.equal(voiceIn('text'), '')
})
test('a voice message is a whole Ogg file with its wave', () => {
  const f = ogg(Array.from({ length: 120 }, () => Buffer.alloc(300, 7)), 5); let at = 0, n = 0, last
  while (at < f.length) { assert.equal(f.toString('latin1', at, at + 4), 'OggS'); const k = f[at + 26]; last = { flags: f[at + 5], granule: Number(f.readBigUInt64LE(at + 6)) }; at += 27 + k + f.subarray(at + 27, at + 27 + k).reduce((a, b) => a + b, 0); n++ }
  assert.equal(at, f.length); assert.equal(n, 5); assert.deepEqual(last, { flags: 4, granule: 120 * 960 })
  const pcm = new Int16Array(24_000 * 3).map((_, i) => (i % 100) * 100), w = Buffer.from(waveform(pcm), 'base64'); assert.equal(w.length, 30); assert.ok(waveform(new Int16Array(24_000 * 60)).length <= 344)
  const wav = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt \x02\0\0\0\0\0data\x04\0\0\0', 'latin1'), Buffer.from([1, 0, 2, 0])]); assert.deepEqual([...samplesOf(wav)], [1, 2])
  const [body, files] = voiceMessage({ data: f, seconds: 2.4, wave: 'AA' }); assert.equal(body.flags, 8192); assert.equal(body.content, undefined); assert.equal(files[0].name, body.attachments[0].filename)
})
