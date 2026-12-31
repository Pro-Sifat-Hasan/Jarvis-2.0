// node --test
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMeetings } from '../src/voice/meetings.mjs'

const DAY = 86_400_000, NOW = 1_800_000_000_000
function setup(t, options) { const dir = mkdtempSync(join(tmpdir(), 'meetings-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return { dir, m: createMeetings({ dir, now: () => NOW, ...options }) } }
const call = (days, people, notes, summary = '') => ({ id: NOW - days * DAY, started: NOW - days * DAY, channel: 'office', people, notes, summary })

test('only who was in the call hears about it, the owner hears all', t => { const { m } = setup(t); m.save(call(1, { a: 'Sam', b: 'Rana' }, 'secret plan')); assert.match(m.about('a'), /secret plan/); assert.equal(m.about('c'), ''); assert.equal(m.about('toString'), ''); assert.match(m.about('c', { owner: true }), /secret plan/) })
test('newest first, without the call that is going on', t => { const { m } = setup(t); m.save(call(3, { a: 'Sam' }, 'old')); m.save(call(1, { a: 'Sam' }, 'new')); m.save(call(0, { a: 'Sam' }, 'now')); const s = m.about('a', { except: NOW }); assert.ok(s.indexOf('new') < s.indexOf('old')); assert.doesNotMatch(s, /\nnow/) })
test('long old calls come as their summary', t => { const { m } = setup(t); m.save(call(1, { a: 'Sam' }, 'x'.repeat(150_000), 'first')); m.save(call(2, { a: 'Sam' }, 'y'.repeat(150_000), 'second')); const s = m.about('a'); assert.match(s, /second/); assert.doesNotMatch(s, /yyy/) })
test('saved again replaces, old ones are deleted', t => { const { m, dir } = setup(t); m.save(call(1, { a: 'Sam' }, 'one')); m.save(call(1, { a: 'Sam' }, 'two')); m.save(call(200, { a: 'Sam' }, 'ancient')); m.tidy(); assert.equal(readdirSync(dir).length, 1); assert.match(m.about('a'), /two/) })
test('nothing saved yet', t => assert.equal(setup(t).m.about('a', { owner: true }), ''))
