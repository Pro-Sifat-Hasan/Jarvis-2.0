// node --test
import test from 'node:test'
import assert from 'node:assert/strict'
import { withMentions } from '../src/discord/mentions.mjs'

const people = [{ id: '1', names: ["Rahim's AI Brain"] }, { id: '2', names: ['Al Rahim', 'rahim7'] }, { id: '3', names: ['Al'] }, { id: '4', names: ['Sam'] }, { id: '5', names: ['Sam'] }]
const is = (text, out, users) => assert.deepEqual(withMentions(text, people), { text: out, users })

test('a name with spaces and an apostrophe', () => is("@Rahim's AI Brain, kudos", '<@1>, kudos', ['1']))
test('a curly apostrophe, other case', () => is('hi @rahim’s ai brain!', 'hi <@1>!', ['1']))
test('the longest name wins', () => is('@Al Rahim and @Al', '<@2> and <@3>', ['2', '3']))
test('the username works, one id for two mentions', () => is('@rahim7 @Al Rahim', '<@2> <@2>', ['2']))
test('a shared name pings nobody', () => is('@Sam', '@Sam', []))
test('no @, part of a word, an email, everyone', () => is('Al Rahim @Alan x@Al @everyone @here', 'Al Rahim @Alan x@Al @everyone @here', []))
test('code stays as it is', () => is('`@Al` @Al', '`@Al` <@3>', ['3']))
test('nobody known', () => assert.deepEqual(withMentions('@Al', []), { text: '@Al', users: [] }))
test('at most five people', () => {
  const many = 'abcdefg'.split('').map((n, i) => ({ id: String(i), names: [n] }))
  assert.equal(withMentions('@a @b @c @d @e @f @g', many).users.length, 5)
})
