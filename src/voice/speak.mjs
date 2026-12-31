// Voice messages the bot sends itself: Google's speech service says the text, and it becomes an Ogg Opus file,
// the only kind Discord shows as a voice message.
import { config } from '../config.mjs'
import { voiceKey } from './hear.mjs'

const RATE = 24_000, FRAME = RATE / 50 // 20 ms
export const MAX_SPOKEN = 1200
export const canSpeak = () => Boolean(voiceKey()) && !voiceKey().startsWith('gsk_')

const CRC = Array.from({ length: 256 }, (_, i) => { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; return r >>> 0 })
function page(packets, { granule, serial, number, flags }) {
  const sizes = packets.flatMap(p => [...Array(Math.floor(p.length / 255)).fill(255), p.length % 255]), h = Buffer.alloc(27 + sizes.length)
  h.write('OggS'); h[5] = flags; h.writeBigUInt64LE(BigInt(granule), 6); h.writeUInt32LE(serial, 14); h.writeUInt32LE(number, 18); h[26] = sizes.length; Buffer.from(sizes).copy(h, 27)
  const b = Buffer.concat([h, ...packets])
  let c = 0; for (const x of b) c = ((c << 8) ^ CRC[((c >>> 24) ^ x) & 255]) >>> 0
  b.writeUInt32LE(c, 22)
  return b
}
/** Opus packets of 20 ms each as an Ogg file. */
export function ogg(packets, serial = 1) {
  const head = Buffer.alloc(19); head.write('OpusHead'); head[8] = 1; head[9] = 1; head.writeUInt16LE(312, 10); head.writeUInt32LE(RATE, 12)
  const tags = Buffer.alloc(8 + 4 + 6 + 4); tags.write('OpusTags'); tags.writeUInt32LE(6, 8); tags.write('jarvis', 12)
  const pages = [page([head], { granule: 0, serial, number: 0, flags: 2 }), page([tags], { granule: 0, serial, number: 1, flags: 0 })]
  for (let i = 0; i < packets.length; i += 50) { const p = packets.slice(i, i + 50); pages.push(page(p, { granule: (i + p.length) * 960, serial, number: pages.length, flags: i + 50 >= packets.length ? 4 : 0 })) }
  return Buffer.concat(pages)
}
/** The sound in a WAV file, as 16 bit samples. */
export function samplesOf(wav) {
  if (wav.toString('latin1', 0, 4) !== 'RIFF') return new Int16Array(wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.length - (wav.length % 2)))
  let at = 12
  while (at + 8 <= wav.length) {
    const size = wav.readUInt32LE(at + 4)
    if (wav.toString('latin1', at, at + 4) === 'data') { const d = wav.subarray(at + 8, Math.min(wav.length, at + 8 + size)); return new Int16Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.length - (d.length % 2))) }
    at += 8 + size + (size % 2)
  }
  throw new Error('no sound came back')
}
/** The little wave Discord draws: at most 256 loudness values. */
export function waveform(pcm) {
  const n = Math.max(1, Math.min(256, Math.floor(pcm.length / (RATE / 10)))), step = Math.floor(pcm.length / n), top = []
  for (let i = 0; i < n; i++) { let m = 0; for (let k = i * step; k < (i + 1) * step; k += 8) m = Math.max(m, Math.abs(pcm[k])); top.push(m) }
  const max = Math.max(1, ...top)
  return Buffer.from(top.map(v => Math.round((v / max) * 255))).toString('base64')
}
/** { data, seconds, wave } of the spoken text. */
export async function speak(text) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.voice?.speakModel || 'gemini-3.8-flash-tts'}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': voiceKey() }, signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({ contents: [{ parts: [{ text: text.slice(0, MAX_SPOKEN) }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: config.call?.voice || 'Charon' } } } } }),
  })
  const d = r.ok && (await r.json()).candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData.data
  if (!d) throw new Error(`speech service ${r.status}`)
  const pcm = samplesOf(Buffer.from(d, 'base64')), { default: Opus } = await import('opusscript'), o = new Opus(RATE, 1, Opus.Application.AUDIO), packets = []
  try {
    for (let i = 0; i < pcm.length; i += FRAME) { const f = new Int16Array(FRAME); f.set(pcm.subarray(i, i + FRAME)); packets.push(Buffer.from(o.encode(Buffer.from(f.buffer), FRAME))) }
  } finally { o.delete() }
  return { data: ogg(packets, (Math.random() * 2 ** 32) >>> 0), seconds: Math.round((pcm.length / RATE) * 100) / 100, wave: waveform(pcm) }
}
/** What to post so that Discord shows it as a voice message: [body, files]. */
export const voiceMessage = v => [{ flags: 8192, attachments: [{ id: '0', filename: 'voice-message.ogg', duration_secs: v.seconds, waveform: v.wave }] }, [{ data: v.data, name: 'voice-message.ogg', type: 'audio/ogg' }]]
