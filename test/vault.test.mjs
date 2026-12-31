// node --test
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clean, createVault } from '../src/brain/vault.mjs'

function setup(t) { const d = mkdtempSync(join(tmpdir(), 'vault-')); t.after(() => rmSync(d, { recursive: true, force: true })); const path = join(d, 'notes'), dir = join(d, 'view'); mkdirSync(join(path, '.obsidian'), { recursive: true }); mkdirSync(join(path, 'A')); mkdirSync(dir); return { path, dir } }

test('a hidden section goes, with what is under it, and the next one stays', () => {
  const s = clean('# Repos\nfine\n## Security cleanup needed\nrepo-x\n### More\nrepo-y\n## Related\nkept', ['security cleanup'])
  assert.doesNotMatch(s, /repo-/); assert.match(s, /fine/); assert.match(s, /## Related\nkept/)
})
test('keys, cards and passwords are taken out', () => {
  for (const x of ['sk-abcdefghijklmnop1234', 'AIza' + 'a'.repeat(30), '4111 1111 1111 1111', 'Password: hunter2', '- WiFi password = abc', '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----']) assert.match(clean(`before\n${x}\nafter`), /^before\n.*\[removed\]\nafter$/, x)
})
test('normal text, dates and prices stay', () => {
  const s = 'No passwords in this vault.\n2026-12-28 to 2026-12-30\n৳19,990 and 21,000 replies\ncommit 05aca78e8c4a\nApp 1509827077'
  assert.equal(clean(s), s)
})
test('copies notes only, follows changes and deletions, never writes to the vault', t => {
  const { path, dir } = setup(t), a = join(path, 'A', 'one.md'), v = createVault({ path, hide: ['^Private/'], index: 'A/one.md' })
  mkdirSync(join(path, 'Private')); writeFileSync(join(path, 'Private', 'p.md'), 'x'); writeFileSync(a, 'first'); writeFileSync(join(path, 'two.md'), 'two'); writeFileSync(join(path, 'pic.png'), 'x'); writeFileSync(join(path, '.obsidian', 'x.md'), 'x')
  v.copyTo(dir); assert.equal(v.index(dir), 'first')
  for (const f of ['Private/p.md', 'pic.png', '.obsidian/x.md']) assert.equal(existsSync(join(dir, 'owner-vault', f)), false, f)
  writeFileSync(a, 'second, longer'); rmSync(join(path, 'two.md')); v.copyTo(dir)
  assert.equal(v.index(dir), 'second, longer'); assert.equal(existsSync(join(dir, 'owner-vault', 'two.md')), false); assert.equal(readFileSync(a, 'utf8'), 'second, longer')
})
test('owner-only notes are never in the copy, only in ownerNotes, and cleaned', t => {
  const { path, dir } = setup(t), v = createVault({ path, hide: ['^Mine/never'], ownerOnly: ['^Mine/'] })
  mkdirSync(join(path, 'Mine')); writeFileSync(join(path, 'Mine', 'me.md'), 'likes tea\nPassword: hunter2'); writeFileSync(join(path, 'Mine', 'never.md'), 'nobody'); writeFileSync(join(path, 'A', 'one.md'), 'open')
  v.copyTo(dir)
  assert.equal(existsSync(join(dir, 'owner-vault', 'Mine')), false); assert.equal(existsSync(join(dir, 'owner-vault', 'A', 'one.md')), true)
  const s = v.ownerNotes(); assert.match(s, /likes tea/); assert.doesNotMatch(s, /hunter2|nobody|open/)
})
test('without owner-only notes there is nothing to add', t => { const { path } = setup(t); assert.equal(createVault({ path }).ownerNotes(), ''); assert.equal(createVault(undefined).ownerNotes(), '') })
test('without a vault nothing happens', t => { const { dir } = setup(t), v = createVault(undefined); v.copyTo(dir); assert.equal(v.index(dir), ''); assert.equal(existsSync(join(dir, 'owner-vault')), false) })
