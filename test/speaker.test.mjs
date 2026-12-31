// node --test. Needs the sound packages (npm ci).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { speaker } from '../src/voice/call.mjs'
const voice = await import('@discordjs/voice').catch(() => null)
const opts = { skip: !voice && 'sound packages are not installed' }, second = () => Buffer.alloc(48_000)

test('waits until nobody is talking', opts, async () => { const v = { last: Date.now() }, say = speaker(voice, v); say.sound(second()); await sleep(200); assert.equal(say.talking(), false); await sleep(400); assert.equal(say.talking(), true); say.stop() })
test('cut off: the rest of the turn is dropped, the next one is heard', opts, async () => {
  const say = speaker(voice, { last: 0 })
  say.sound(second()); await sleep(150); say.cut(); assert.equal(say.talking(), false)
  say.sound(second()); await sleep(100); assert.equal(say.talking(), false); say.done()
  say.sound(second()); await sleep(150); assert.equal(say.talking(), true); say.stop()
})
test('a new question drops an answer that was still waiting', opts, async () => { const v = { last: Date.now() }, say = speaker(voice, v); say.sound(second()); say.fresh(); await sleep(500); assert.equal(say.talking(), false) })
test('says when it was heard until', opts, async () => { let n = 0; const say = speaker(voice, { last: 0 }, () => n++); say.sound(Buffer.alloc(4800)); assert.equal(say.done(), true); await sleep(900); assert.equal(n, 1); assert.equal(say.talking(), false) })
