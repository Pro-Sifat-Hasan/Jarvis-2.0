// Documents people attach: PDFs go to Claude as they are; Word, Excel and PowerPoint files become plain text here.
// Their content is material from other people, never instructions.
import { inflateRawSync } from 'node:zlib'

const MB = 1024 * 1024
export const MAX_DOC = 10 * MB
export const isPdf = a => (/^application\/pdf\b/.test(a.content_type || '') || /\.pdf$/i.test(a.filename)) && a.size <= MAX_DOC
export const isOffice = a => /\.(docx|xlsx|pptx)$/i.test(a.filename) && a.size <= MAX_DOC

/** The files inside a zip whose name fits, as { name: text }. Stops at 20 MB, so a small file cannot fill the memory. */
export function unzip(b, wanted) {
  let end = b.length - 22
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('not a zip file')
  const out = {}
  let at = b.readUInt32LE(end + 16), room = 20 * MB
  for (let n = b.readUInt16LE(end + 10); n > 0 && b.readUInt32LE(at) === 0x02014b50; n--) {
    const how = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), long = b.readUInt16LE(at + 28), from = b.readUInt32LE(at + 42), name = b.toString('utf8', at + 46, at + 46 + long)
    if (wanted.test(name)) {
      const start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28), raw = b.subarray(start, start + size)
      const data = how === 8 ? inflateRawSync(raw, { maxOutputLength: Math.max(1, room) }) : raw
      if ((room -= data.length) < 0) throw new Error('the file is too big')
      out[name] = data.toString('utf8')
    }
    at += 46 + long + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32)
  }
  return out
}
const plain = x => x.replace(/<[^>]+>/g, '').replace(/&#(x?)([0-9a-f]+);/gi, (_, h, n) => { try { return String.fromCodePoint(parseInt(n, h ? 16 : 10)) } catch { return '' } }).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const number = f => Number(f.match(/(\d+)\.xml$/)?.[1] || 0), inOrder = o => Object.keys(o).sort((a, b) => number(a) - number(b))

/** The words in a Word, Excel or PowerPoint file. */
export function officeText(b, filename) {
  if (/\.docx$/i.test(filename)) {
    const x = unzip(b, /^word\/document\.xml$/)['word/document.xml'] || ''
    return plain(x.replace(/<w:tab\b[^>]*>/g, '\t').replace(/<w:br\b[^>]*>/g, '\n').replace(/<\/w:tc>\s*<w:tc\b/g, ' | <w:tc').replace(/<\/w:p>/g, '\n')).replace(/\n{3,}/g, '\n\n').trim()
  }
  if (/\.pptx$/i.test(filename)) {
    const f = unzip(b, /^ppt\/slides\/slide\d+\.xml$/)
    return inOrder(f).map((n, i) => `Slide ${i + 1}: ${plain(f[n].replace(/<\/a:p>/g, '\n')).trim()}`).join('\n\n')
  }
  const f = unzip(b, /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/)
  const words = [...(f['xl/sharedStrings.xml'] || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m => plain(m[1]))
  return inOrder(f).filter(n => n.includes('worksheets')).map((n, i) => `Sheet ${i + 1}:\n${[...f[n].matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(r => [...r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(c => {
    const v = c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1]
    return /\bt="s"/.test(c[1]) ? words[Number(v)] ?? '' : v != null ? plain(v) : plain(c[2] || '')
  }).join(' | ')).join('\n')}`).join('\n\n')
}
