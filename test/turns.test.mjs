// node --test
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTurns, nameFinder } from '../src/voice/turns.mjs'
import { join, loud, pcmForDiscord } from '../src/voice/sound.mjs'

const names = nameFinder('Jarvis'), frame = new Int16Array(320).fill(1000)
for (const s of ['Jarvis, ki obostha', 'hey jarvis', 'জার্ভিস, বলেন', 'আচ্ছা জারভিস শুনেন', 'জার্ভিশ']) test(`spoken to: ${s}`, () => assert.ok(names.first(s)))
for (const s of ['Jarvis er voice ta bhalo', 'জার্ভিসের ভয়েস', 'জার্ভিসকে বলো', "Jarvis's voice", 'kalke jarvis bollo']) test(`only the name in it: ${s}`, () => { assert.ok(names.any(s)); assert.equal(names.first(s), false) })
for (const s of ['Jaris duplicate period', 'Jarris', 'জেরিস, ডুপ্লিকেট', 'জারিস']) test(`sounds like its name: ${s}`, () => assert.ok(names.any(s)))
for (const s of ['service ta bondho', 'সার্ভিস চার্জ কত', 'nervous lagche', 'জরিপ করবো', 'harvest']) test(`not its name: ${s}`, () => assert.equal(names.any(s), false))
test('another bot name', () => assert.ok(nameFinder('Max').first('hi max')))

function setup(judge = async () => true, complete, why) {
  const c = { t: 1e6, talking: false }, did = [], judged = []
  const bot = { begin: () => did.push('begin'), feed: () => { if (did.at(-1) !== 'sound') did.push('sound') }, finish: () => did.push('finish'), cut: () => { c.talking = false; did.push('cut'); turns.spoke() }, talking: () => c.talking }
  const turns = createTurns({ names, bot, complete, why, now: () => c.t, judge: async (id, text, how) => { judged.push(text); return judge(text, how) } })
  /** People talk for some time; at: { ms: text the ears recognise then }. */
  const talk = async (ids, ms, at = {}) => { for (let i = 0; i < ms; i += 20) { for (const id of ids) turns.hear(id, frame, true); if (at[i]) turns.text(ids[0], at[i], false); if (i % 100 === 0) turns.tick(); c.t += 20; await null } }
  const quiet = async ms => { for (let i = 0; i < ms; i += 100) { turns.tick(); c.t += 100; await new Promise(r => setImmediate(r)) } }
  const botTalks = async ms => { turns.done(); c.talking = true; await quiet(ms); if (c.talking) { c.talking = false; turns.spoke() } }
  return { turns, c, did, judged, talk, quiet, botTalks }
}
test('talk between people is never its turn', async () => { const x = setup(async () => false); await x.talk(['a'], 2000, { 1000: 'kalke meeting' }); await x.quiet(2000); await x.talk(['b'], 2000, { 1000: 'thik ache' }); await x.quiet(2000); assert.deepEqual(x.did, []) })
test('called by name: hears it from the first word, answers after the pause', async () => { const x = setup(); await x.talk(['a'], 3000, { 1000: 'Jarvis, amra ki' }); assert.deepEqual(x.did, ['begin', 'sound']); await x.quiet(1200); assert.deepEqual(x.did, ['begin', 'sound', 'finish']) })
test('talked about, not to: judged and left alone', async () => { const x = setup(async () => false); await x.talk(['a'], 3000, { 1000: 'kalke Jarvis er voice' }); await x.quiet(2000); assert.deepEqual(x.did, []); assert.equal(x.judged.length, 1) })
test('the name at the end counts when it is meant', async () => { const x = setup(); await x.talk(['a'], 3000, { 2500: 'tomar ki mone hoy Jarvis' }); await x.quiet(1200); assert.deepEqual(x.did, ['begin', 'sound', 'finish']) })
test('a short call whose name is recognised late', async () => { const x = setup(); await x.talk(['a'], 500); await x.quiet(1000); x.turns.text('a', 'Jarvis?', true); assert.deepEqual(x.did, ['begin', 'sound', 'finish']) })
test('going on after a pause belongs to the question', async () => { const x = setup(); await x.talk(['a'], 2000, { 1000: 'Jarvis, ekta kotha' }); await x.quiet(1200); await x.talk(['a'], 1000); assert.deepEqual(x.did, ['begin', 'sound', 'finish', 'begin', 'sound']) })
test('its name came out wrong: the judge still notices', async () => { const x = setup(async t => /There is/.test(t)); await x.talk(['a'], 2000, { 1000: 'There is, duplicate' }); await x.quiet(900); x.turns.text('a', 'There is, duplicate period ki', true); await x.quiet(2200); assert.deepEqual(x.did, ['begin', 'sound', 'finish']) })
test('does not ask the judge without end', async () => { const x = setup(async () => false); for (let i = 0; i < 30; i++) { await x.talk(['a'], 300, { 200: 'kotha' }); x.turns.text('a', 'kotha', true); await x.quiet(1000) } assert.ok(x.judged.length > 5 && x.judged.length <= 30) })
test('one look at a sentence that is not for it', async () => { const x = setup(async () => false); await x.talk(['a'], 2000, { 500: 'ami', 1000: 'ami kalke', 1500: 'ami kalke korbo' }); await x.quiet(900); x.turns.text('a', 'ami kalke korbo.', true); await x.quiet(500); assert.deepEqual(x.judged, ['ami kalke korbo.']) })
test('the same person goes on without the name, somebody else does not', async () => {
  const x = setup(async (t, how) => how.follows || how.named); await x.talk(['a'], 2000, { 1000: 'Jarvis, ki' }); await x.quiet(1000); await x.botTalks(2000); x.did.length = 0
  await x.talk(['b'], 2000, { 1000: 'amar mone hoy' }); await x.quiet(2000); assert.deepEqual(x.did, [])
  await x.talk(['a'], 2000, { 1000: 'ar keno?' }); await x.quiet(2000); assert.deepEqual(x.did, ['begin', 'sound', 'finish'])
})
test('one call by name is enough for a longer conversation', async () => {
  const x = setup(async (t, how) => how.follows); await x.talk(['a'], 1500, { 1000: 'Jarvis, shunen' }); x.turns.text('a', 'Jarvis, shunen', true); await x.quiet(1000); await x.botTalks(1000)
  for (let i = 0; i < 4; i++) { x.did.length = 0; await x.quiet(40_000); await x.talk(['a'], 1500, { 1000: `proshno ${i}` }); x.turns.text('a', `proshno ${i}`, true); await x.quiet(1000); assert.deepEqual(x.did, ['begin', 'sound', 'finish']); await x.botTalks(1000) }
})
test('words belong to who said them, also when two talk at once', async () => {
  const x = setup(async () => false); await x.talk(['a', 'b'], 1000); x.turns.text('b', 'Jarvis, amar proshno', false); x.turns.text('a', 'ami kalke korbo', true)
  await x.quiet(1200); assert.deepEqual(x.did, ['begin', 'sound', 'finish']); assert.ok(x.judged.every(t => t === 'ami kalke korbo'))
})
test('a short pause inside a sentence does not lose its words', async () => {
  const x = setup(async t => /shesh/.test(t)); await x.talk(['a'], 1000, { 800: 'amra ki eta' }); await x.quiet(900); await x.talk(['a'], 1000, { 800: 'amra ki eta aj shesh korbo Jarvis' }); await x.quiet(1000)
  assert.deepEqual(x.did, ['begin', 'sound', 'finish'])
})
test('hmm does not stop it, talking over it does', async () => {
  const x = setup(); await x.talk(['a'], 2000, { 1000: 'Jarvis, ki' }); await x.quiet(1000); x.turns.done(); x.c.talking = true; x.did.length = 0
  await x.talk(['a'], 300); await x.quiet(900); assert.equal(x.did.includes('cut'), false)
  await x.talk(['a'], 1000); assert.ok(x.did.includes('cut'))
})
test('two people call it: one after the other', async () => {
  const x = setup(); await x.talk(['a'], 2000, { 1000: 'Jarvis, ki' }); await x.quiet(1000); x.turns.done(); x.c.talking = true; x.did.length = 0
  await x.talk(['b'], 1400, { 800: 'Jarvis, amaro' }); await x.quiet(1200); assert.deepEqual(x.did, [])
  x.c.talking = false; x.turns.spoke(); await x.quiet(200); assert.deepEqual(x.did, ['begin', 'sound', 'finish'])
})
test('alone with one person no name is needed', async () => { const x = setup(); x.turns.alone(true); await x.talk(['a'], 1000); await x.quiet(1700); assert.deepEqual(x.did, ['begin', 'sound', 'finish']) })
test('the judge does not answer: the name decides', async () => { const x = setup(async () => { throw new Error('busy') }); await x.talk(['a'], 2000, { 1500: 'bolen to Jarvis' }); await x.quiet(1200); assert.equal(x.did.length, 3) })

test('24 kHz mono becomes 48 kHz stereo', () => { const b = pcmForDiscord(Buffer.from(Int16Array.from([0, 100]).buffer)); assert.deepEqual([...new Int16Array(b.buffer, b.byteOffset, b.length / 2)], [0, 0, 50, 50, 100, 100, 100, 100]) })
test('join puts pieces together', () => assert.deepEqual([...join([Int16Array.from([1, 2]), Int16Array.from([3])])], [1, 2, 3]))
test('silence is not loud', () => { assert.equal(loud(new Int16Array(320).fill(50)), false); assert.ok(loud(frame)) })
test('thinking in the middle of a sentence: it waits', async () => {
  const x = setup(undefined, async (id, t) => /ki$/.test(t)); await x.talk(['a'], 2000, { 1000: 'Jarvis, duplicate period' }); await x.quiet(1800); assert.deepEqual(x.did, ['begin', 'sound'])
  await x.talk(['a'], 1000, { 500: 'Jarvis, duplicate period ta ki' }); await x.quiet(1000); assert.deepEqual(x.did, ['begin', 'sound', 'finish'])
})
test('words that lead on are never the end, but it does not wait for ever', async () => { const x = setup(); await x.talk(['a'], 2000, { 1000: 'Jarvis, amader client মানে' }); await x.quiet(2000); assert.equal(x.did.includes('finish'), false); await x.quiet(900); assert.equal(x.did.at(-1), 'finish') })
test('the check does not answer: a middle wait', async () => { const x = setup(undefined, () => new Promise(() => {})); await x.talk(['a'], 2000, { 1000: 'Jarvis, ki' }); await x.quiet(1200); assert.equal(x.did.includes('finish'), false); await x.quiet(600); assert.equal(x.did.at(-1), 'finish') })
test('asked to be quiet: only the name brings it back', async () => {
  const x = setup(async (t, how) => how.follows); x.turns.alone(true); await x.talk(['a'], 1000, { 500: 'Jarvis, chup thako' }); await x.quiet(1000); x.turns.hush(); await x.botTalks(500); await x.quiet(4000); x.did.length = 0
  await x.talk(['a'], 1500, { 1000: 'ami bhabchi' }); await x.quiet(3000); assert.deepEqual(x.did, []); await x.talk(['a'], 1500, { 1000: 'Jarvis, bolen' }); await x.quiet(1000); assert.equal(x.did.at(-1), 'finish')
})
test('a very short call is not lost', async () => { const x = setup(); await x.talk(['a'], 100); await x.quiet(1200); x.turns.text('a', 'Jarvis?', true); assert.equal(x.did.at(-1), 'finish') })
test('says why it did not answer', async () => { const said = [], x = setup(async () => false, undefined, (id, r) => said.push(r)); await x.talk(['a'], 2000, { 1000: 'kalke Jarvis er voice' }); await x.quiet(1200); x.turns.text('b', 'Jarvis?', true); assert.equal(said.length, 2) })
