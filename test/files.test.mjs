import assert from 'node:assert/strict'
import test from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { isOffice, isPdf, officeText, unzip } from '../src/discord/files.mjs'
import { asksProgress } from '../src/discord/progress.mjs'
import { isVoice } from '../src/voice/hear.mjs'

function zip(files) {
  const parts = [], dir = []; let at = 0
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), d = deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length
  }
  const e = Buffer.alloc(22), D = Buffer.concat(dir); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(D.length, 12); e.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, D, e])
}
test('Word, Excel and PowerPoint become text', () => {
  assert.equal(officeText(zip({ 'word/document.xml': '<w:p><w:r><w:t>Hello &amp; বাংলা</w:t></w:r></w:p><w:p><w:t>Two</w:t></w:p>' }), 'a.docx'), 'Hello & বাংলা\nTwo')
  assert.equal(officeText(zip({ 'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><r><t>A</t></r><r><t>nn</t></r></si></sst>', 'xl/worksheets/sheet1.xml': '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"/></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>42</v></c></row>' }), 'a.xlsx'), 'Sheet 1:\nName | \nAnn | 42')
  assert.match(officeText(zip({ 'ppt/slides/slide10.xml': '<a:t>Last</a:t>', 'ppt/slides/slide2.xml': '<a:t>First</a:t>' }), 'a.pptx'), /Slide 1: First\n\nSlide 2: Last/)
})
test('a broken file, or one that grows too big, is refused', () => {
  assert.throws(() => officeText(Buffer.from('no zip at all, really nothing'), 'a.docx'))
  assert.throws(() => unzip(zip({ 'word/document.xml': 'x'.repeat(21 * 1024 * 1024) }), /./))
})
test('files are known by type or name', () => {
  assert.ok(isPdf({ filename: 'a.PDF', size: 10 })); assert.ok(!isPdf({ filename: 'a.pdf', size: 11 * 1024 * 1024 })); assert.ok(isOffice({ filename: 'x.docx', size: 1 }))
  assert.ok(isVoice({ filename: 'call.m4a' })); assert.ok(isVoice({ filename: 'x', content_type: 'audio/ogg' })); assert.ok(!isVoice({ filename: 'a.png', content_type: 'image/png' }))
})
test('knows "how far are you?" from a new request', () => {
  for (const t of ['koto dur?', 'kotodur holo', 'কত দূর হইলো?', 'কি কাজ করতেছ', 'how far are you?', '<@123> screenshot dao', 'ki korteso', 'ki obostha', 'what are you doing?']) assert.ok(asksProgress(t), t)
  for (const t of ['', 'also check the pricing page', 'ar ekta kotha, header er color ta dekho', 'open example.org instead', 'x'.repeat(100) + ' koto dur']) assert.ok(!asksProgress(t), t)
})
