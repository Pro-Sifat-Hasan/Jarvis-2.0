import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createLessons, lessonsIn, withoutLessons } from '../src/brain/lessons.mjs'
import { answersOf, box, buttons, filled, form, proposal, questionButtons, questionForm, questionsIn, questionText, settled } from '../src/discord/ui.mjs'
import { createActions } from '../src/hands/actions.mjs'
import { createActivity } from '../src/work/activity.mjs'
import { createQuestions } from '../src/work/questions.mjs'

const dir = () => mkdtempSync(join(tmpdir(), 'ui-'))
const ONE = 'Text.\n[[ASK\nQuestion: Start now?\nChoice: Yes, start\nChoice: Not now\n]]'
const MANY = `[[ASK\nQuestion: ${'Which pages should show the new number to the counselors '.repeat(3)}\nChoice: Inbox\nChoice: Lead Desk\nPick: several\nQuestion: Which colour?\nChoice: Blue\nChoice: Green\nQuestion: What should the title say?\n]]`
/** The limits Discord sets; it refuses the whole message or form when one is broken. */
function fits(f) {
  const c = f.data.components; assert.ok(f.data.title.length <= 45 && c.length >= 1 && c.length <= 5)
  for (const l of c) {
    assert.equal(l.type, 18); assert.ok(l.label.length <= 45 && (l.description || '').length <= 100); assert.ok([4, 21, 22].includes(l.component.type))
    if (l.component.options) assert.ok(l.component.options.length >= 2 && l.component.options.length <= 10 && l.component.options.every(o => o.label.length <= 100))
  }
}
test('one question with a few choices becomes buttons, with a way to say something else', () => {
  const q = questionsIn(ONE); assert.deepEqual(q, [{ text: 'Start now?', choices: ['Yes, start', 'Not now'], several: false }])
  const b = questionButtons('0a', q)[0].components; assert.deepEqual(b.map(x => x.label), ['Yes, start', 'Not now', 'Something else…']); assert.equal(b[1].custom_id, 'ask:0a:1')
  assert.equal(questionText('Ready.', q), 'Ready.\n\n**Start now?**'); fits(questionForm('0a', q)); assert.deepEqual(questionsIn('no block'), [])
})
test('several questions become a form with check marks, one choice and an input box', () => {
  const q = questionsIn(MANY), f = questionForm('0a', q); fits(f)
  assert.deepEqual(f.data.components.map(x => x.component.type), [22, 21, 4, 4]); assert.equal(questionButtons('0a', q)[0].components.length, 1); assert.match(questionText('', q), /2\. Which colour\?\n-# Blue · Green/)
  const got = filled({ components: [{ type: 18, component: { type: 22, custom_id: 'q0', values: ['0', '1'] } }, { type: 18, component: { type: 21, custom_id: 'q1', value: '1' } }, { type: 18, component: { type: 4, custom_id: 'q2', value: ' Hello ' } }, { type: 18, component: { type: 4, custom_id: 'text', value: '' } }] })
  const r = answersOf(q, got); assert.equal(r.typed, 'Inbox, Lead Desk\nGreen\nHello'); assert.match(r.text, /Which colour\? Green/)
  assert.equal(answersOf(q, filled({ components: [{ type: 18, component: { type: 21, custom_id: 'q1', value: null } }] })).text, ''); assert.equal(questionsIn(`[[ASK\n${'Question: a?\n'.repeat(9)}]]`).length, 4)
})
test('rows and boxes keep to the limits', () => {
  assert.equal(buttons(...Array(9).fill(['x'.repeat(200), 'a']))[0].components.length, 5); assert.equal(buttons(['x'.repeat(200), 'a'])[0].components[0].label.length, 80)
  assert.deepEqual(buttons(false, ['Open', 'https://x.y'])[0].components, [{ type: 2, style: 5, label: 'Open', url: 'https://x.y' }])
  fits(box('a', 'A very long title that goes on and on and on for ever', 'A very long label that goes on and on and on for ever')); fits(form('a', 't', [{ id: 'x', label: 'ok' }])); assert.ok(settled('x'.repeat(3000), 'y'.repeat(900)).content.length <= 2000)
})
test('a proposal shows the exact text, whatever is in it', () => {
  const p = proposal('0123456789abcdef', 'WhatsApp to Ann\n\n```**x**', 'whatsapp_send'); assert.match(p.embeds[0].description, /^```\nWhatsApp to Ann\n\n'''\*\*x\*\*\n```$/)
  assert.deepEqual(p.components[0].components.map(b => b.custom_id), ['do:0123456789abcdef', 'ch:0123456789abcdef', 'no:0123456789abcdef']); assert.match(proposal('0', 'x', 'unknown').content, /Shall I do this/)
})
test('a proposal can be looked at without doing it', async () => {
  let id, done = 0; const a = createActions({ dir: dir(), kinds: { t: { check() {}, show: x => x.m, run: async () => { done++; return 'ok' } } }, ask: async i => { id = i } })
  await a.propose('t', { m: 'hi' }); assert.deepEqual(a.peek(id).args, { m: 'hi' }); assert.equal(a.peek('../../x'), null); await a.decide(id, false); assert.equal(a.peek(id), null); assert.equal((await a.decide(id, true)).ok, false); assert.equal(done, 0)
})
test('a question counts once, also after a restart', () => {
  const d = dir(); createQuestions({ dir: d }).add({ id: 'a', whoId: 'ann', channel: 'c', questions: [] }); const q = createQuestions({ dir: d })
  assert.equal(q.open('c', 'bob').length, 0); assert.equal(q.open('c', 'ann').length, 1); assert.ok(q.take('a')); assert.equal(q.take('a'), null); assert.equal(q.get('a'), undefined)
})
test('failed work starts again only once', () => {
  const a = createActivity({ dir: dir() }), id = a.add({ kind: 'development', title: 't', who: 'Ann', whoId: 'ann', channel: 'c', job: { message: 'm' } })
  assert.equal(a.again(id), null); a.end(id, 'failed', 'x'); assert.equal(a.again(id).job.message, 'm'); assert.equal(a.again(id), null)
})
test('lessons: kept, improved and dropped; private ones apart; no secrets', () => {
  const l = createLessons({ dir: dir() })
  assert.ok(l.keep({ text: 'Look at the running work first.' })); assert.equal(l.keep({ text: 'look at the running work first.' }), false); assert.ok(l.keep({ text: 'Never write before ten.', secret: true }))
  assert.equal(l.text(), '1. Look at the running work first.'); assert.equal(l.text({ secret: true }), '2. Never write before ten.')
  assert.ok(l.keep({ number: 1, text: 'Better.' })); assert.equal(l.text(), '1. Better.'); assert.ok(l.drop(1)); assert.equal(l.drop(1), false); assert.equal(l.keep({ text: 'password: hunter2222' }), false)
  const t = 'Right.\n[[LESSON FOR ALL: Be short.]]\n[[LESSON 4 GONE]]'
  assert.deepEqual(lessonsIn(t), [{ number: undefined, forAll: true, gone: false, text: 'Be short.' }, { number: 4, forAll: false, gone: true, text: '' }]); assert.equal(withoutLessons(t), 'Right.'); assert.deepEqual(lessonsIn('[[LESSON: a]]')[0].forAll, false)
})
