// node --test
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMemory } from '../src/voice/memory.mjs'

function setup() { const c = { t: 1_000_000 }; return { c, m: createMemory({ nameOf: id => ({ a: 'Sam', b: 'Rana' })[id], now: () => c.t }) } }
const said = m => m.text().split('\n').map(l => l.replace(/^\[\d\d:\d\d\] /, ''))

test('names stay right when two talk at once, in the order they began', () => { const { m, c } = setup(); m.heard('a', 'ami', false); c.t += 100; m.heard('b', 'na', false); c.t += 100; m.heard('b', 'na ami', true); m.heard('a', 'ami korbo', true); assert.deepEqual(said(m), ['Sam: ami korbo', 'Rana: na ami']) })
test('knows also what is being said right now', () => { const { m } = setup(); m.heard('a', 'design ta', false); assert.deepEqual(said(m), ['Sam: design ta']) })
test('news: only once, not its own words, not what the caller says now', () => { const { m } = setup(); m.event('Rana joined the call'); m.heard('b', 'kalke dibo', true); m.said('ji'); m.heard('a', 'Jarvis', false); assert.equal(m.news('a'), 'Rana joined the call\nRana: kalke dibo'); assert.equal(m.news('a'), '') })
test('forgets everything, also what comes late', () => { const { m } = setup(); m.heard('a', 'secret', false); m.clear(); m.heard('a', 'secret', true); assert.equal(m.text(), '') })
